import { SignJWT, jwtVerify } from "jose";
import { NextResponse } from "next/server";
import { getCloudflareEnv } from "@/lib/cloudflare-env";
import type { SessionPayload, UserRole } from "@/types";

export const SESSION_COOKIE_NAME = "apex_session";
export const PENDING_2FA_COOKIE_NAME = "apex_2fa_pending";

const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours
const PENDING_2FA_TTL_SECONDS = 60 * 5; // 5 minutes

async function getJwtSecretBytes(): Promise<Uint8Array> {
  const cfEnv = await getCloudflareEnv();
  const secret =
    cfEnv?.JWT_SECRET ||
    process.env.JWT_SECRET ||
    "dev-only-insecure-fallback-secret-change-me-in-production-64chars!!";
  return new TextEncoder().encode(secret);
}

export function shouldUseSecureCookie(requestUrl?: string): boolean {
  if (process.env.FORCE_SECURE_COOKIES === "true") return true;
  if (requestUrl && requestUrl.startsWith("https://")) return true;
  if (process.env.NODE_ENV === "production" && process.env.FORCE_SECURE_COOKIES !== "false") {
    return true;
  }
  return false;
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({
    username: payload.username,
    email: payload.email,
    role: payload.role,
    displayName: payload.displayName,
    teamId: payload.teamId,
    twoFactorVerified: payload.twoFactorVerified,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(await getJwtSecretBytes());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, await getJwtSecretBytes(), {
      algorithms: ["HS256"],
    });
    if (!payload.sub || typeof payload.role !== "string") return null;
    return {
      sub: payload.sub,
      username: String(payload.username ?? ""),
      email: String(payload.email ?? ""),
      role: payload.role as UserRole,
      displayName: String(payload.displayName ?? ""),
      teamId: payload.teamId ? String(payload.teamId) : null,
      twoFactorVerified: Boolean(payload.twoFactorVerified),
      iat: payload.iat,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export async function signPending2FAToken(userId: string, username: string): Promise<string> {
  return new SignJWT({
    purpose: "admin_2fa_challenge",
    username,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${PENDING_2FA_TTL_SECONDS}s`)
    .sign(await getJwtSecretBytes());
}

export async function verifyPending2FAToken(
  token: string
): Promise<{ userId: string; username: string } | null> {
  try {
    const { payload } = await jwtVerify(token, await getJwtSecretBytes(), {
      algorithms: ["HS256"],
    });
    if (!payload.sub || payload.purpose !== "admin_2fa_challenge") return null;
    return {
      userId: payload.sub,
      username: String(payload.username ?? ""),
    };
  } catch {
    return null;
  }
}

export function attachSessionCookie(
  response: NextResponse,
  token: string,
  requestUrl?: string
): void {
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: shouldUseSecureCookie(requestUrl),
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function attachPending2FACookie(
  response: NextResponse,
  token: string,
  requestUrl?: string
): void {
  response.cookies.set(PENDING_2FA_COOKIE_NAME, token, {
    httpOnly: true,
    secure: shouldUseSecureCookie(requestUrl),
    sameSite: "strict",
    path: "/",
    maxAge: PENDING_2FA_TTL_SECONDS,
  });
}

export function clearAuthCookies(response: NextResponse, requestUrl?: string): void {
  const secure = shouldUseSecureCookie(requestUrl);
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  response.cookies.set(PENDING_2FA_COOKIE_NAME, "", {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}

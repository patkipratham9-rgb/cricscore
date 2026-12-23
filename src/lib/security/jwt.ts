import { SignJWT, jwtVerify } from "jose";
import { NextResponse } from "next/server";
import { getCloudflareEnv } from "@/lib/cloudflare-env";
import type { SessionPayload, UserRole } from "@/types";

export const SESSION_COOKIE_NAME = "apex_session";
export const REFRESH_COOKIE_NAME = "apex_refresh";
export const PENDING_2FA_COOKIE_NAME = "apex_2fa_pending";

// Role-differentiated session lifetimes
export const USER_ACCESS_TTL_SECONDS = 60 * 60; // 1 hour (short-lived access token)
export const USER_REFRESH_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days (rotating refresh token)
export const PENDING_2FA_TTL_SECONDS = 60 * 5; // 5 minutes

export function getAdminAccessTtlSeconds(): number {
  const raw = Number(process.env.ADMIN_SESSION_TTL_SECONDS);
  if (Number.isFinite(raw) && raw >= 120 && raw <= 3600) {
    return Math.floor(raw);
  }
  return 60 * 15; // 15 minutes strict access-token-only Admin session
}

// Per-user session invalidation watermark (in-memory + checked alongside password rotation)
const globalForRevocation = globalThis as unknown as {
  __csRevokedBeforeSec?: Map<string, number>;
};
const revokedBeforeMap =
  globalForRevocation.__csRevokedBeforeSec ??
  (() => {
    const m = new Map<string, number>();
    globalForRevocation.__csRevokedBeforeSec = m;
    return m;
  })();

/**
 * Immediately invalidates all JWTs issued for `userId` at or before now.
 */
export function revokeUserSessions(userId: string): void {
  const nowSec = Math.floor(Date.now() / 1000);
  revokedBeforeMap.set(userId, nowSec);
}

export function isSessionRevoked(userId: string, iat?: number): boolean {
  const revokedAt = revokedBeforeMap.get(userId);
  if (!revokedAt) return false;
  if (typeof iat !== "number") return true;
  return iat <= revokedAt;
}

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
  if (process.env.FORCE_SECURE_COOKIES === "false") return false;
  if (requestUrl && requestUrl.startsWith("https://")) return true;
  if (process.env.NODE_ENV === "production") {
    return true;
  }
  return false;
}

export async function signSessionToken(
  payload: SessionPayload,
  ttlOverrideSeconds?: number
): Promise<string> {
  const ttl =
    typeof ttlOverrideSeconds === "number" && ttlOverrideSeconds > 0
      ? Math.floor(ttlOverrideSeconds)
      : payload.role === "ADMIN"
        ? getAdminAccessTtlSeconds()
        : USER_ACCESS_TTL_SECONDS;

  return new SignJWT({
    purpose: "access_session",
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
    .setExpirationTime(`${ttl}s`)
    .sign(await getJwtSecretBytes());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, await getJwtSecretBytes(), {
      algorithms: ["HS256"],
    });
    if (!payload.sub || typeof payload.role !== "string") return null;
    if (payload.purpose === "session_refresh" || payload.purpose === "admin_2fa_challenge") {
      return null;
    }
    if (isSessionRevoked(payload.sub, payload.iat)) {
      return null;
    }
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

/**
 * Issues a rotating 7-day refresh token strictly for non-ADMIN accounts.
 * Admin sessions are access-token-only and must NEVER receive a refresh token.
 */
export async function signRefreshToken(payload: SessionPayload): Promise<string> {
  if (payload.role === "ADMIN") {
    throw new Error("Admin accounts are strictly access-token-only and cannot receive refresh tokens.");
  }
  const jtiBytes = new Uint8Array(12);
  crypto.getRandomValues(jtiBytes);
  const jti = Array.from(jtiBytes, (b) => b.toString(16).padStart(2, "0")).join("");

  return new SignJWT({
    purpose: "session_refresh",
    username: payload.username,
    email: payload.email,
    role: payload.role,
    displayName: payload.displayName,
    teamId: payload.teamId,
    twoFactorVerified: false,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(payload.sub)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${USER_REFRESH_TTL_SECONDS}s`)
    .sign(await getJwtSecretBytes());
}

/**
 * Verifies a rotating refresh token for non-ADMIN users. Strictly rejects ADMIN tokens.
 */
export async function verifyRefreshToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, await getJwtSecretBytes(), {
      algorithms: ["HS256"],
    });
    if (
      !payload.sub ||
      payload.purpose !== "session_refresh" ||
      typeof payload.role !== "string" ||
      payload.role === "ADMIN"
    ) {
      return null;
    }
    if (isSessionRevoked(payload.sub, payload.iat)) {
      return null;
    }
    return {
      sub: payload.sub,
      username: String(payload.username ?? ""),
      email: String(payload.email ?? ""),
      role: payload.role as UserRole,
      displayName: String(payload.displayName ?? ""),
      teamId: payload.teamId ? String(payload.teamId) : null,
      twoFactorVerified: false,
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
  requestUrl?: string,
  role?: UserRole
): void {
  const maxAge =
    role === "ADMIN" ? getAdminAccessTtlSeconds() : USER_ACCESS_TTL_SECONDS;
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: shouldUseSecureCookie(requestUrl),
    sameSite: "strict",
    path: "/",
    maxAge,
  });
}

export function attachRefreshCookie(
  response: NextResponse,
  token: string,
  requestUrl?: string
): void {
  response.cookies.set(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: shouldUseSecureCookie(requestUrl),
    sameSite: "lax",
    path: "/",
    maxAge: USER_REFRESH_TTL_SECONDS,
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
  response.cookies.set(REFRESH_COOKIE_NAME, "", {
    httpOnly: true,
    secure,
    sameSite: "lax",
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

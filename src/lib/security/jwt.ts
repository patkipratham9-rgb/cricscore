import { SignJWT, jwtVerify } from "jose";
import { NextResponse } from "next/server";
import { getCloudflareEnv } from "@/lib/cloudflare-env";
import { GUEST_FIRST_SEEN_COOKIE } from "@/lib/guest-session";
import type { SessionPayload, UserRole } from "@/types";

export const SESSION_COOKIE_NAME = "apex_session";
export const REFRESH_COOKIE_NAME = "apex_refresh";
export const SESSION_CAP_COOKIE_NAME = "apex_session_cap";
export const PENDING_2FA_COOKIE_NAME = "apex_2fa_pending";

// Role-differentiated session lifetimes with a strict 48-hour authenticated hard cap
export const USER_ACCESS_TTL_SECONDS = 60 * 60; // 1 hour (short-lived access token)
export const SESSION_HARD_CAP_SECONDS = 60 * 60 * 48; // 48 hours absolute hard cap
export const SESSION_HARD_CAP_MS = SESSION_HARD_CAP_SECONDS * 1000;
export const USER_REFRESH_TTL_SECONDS = SESSION_HARD_CAP_SECONDS; // Never exceeds 48h cap
export const PENDING_2FA_TTL_SECONDS = 60 * 5; // 5 minutes

export interface SessionCapPayload {
  sub: string;
  role: UserRole;
  sessionStartedAt: number;
  sessionExpiresAt: number;
}

export function getAdminAccessTtlSeconds(): number {
  const raw = Number(process.env.ADMIN_SESSION_TTL_SECONDS);
  if (Number.isFinite(raw) && raw >= 120 && raw <= 3600) {
    return Math.floor(raw);
  }
  return 60 * 15; // 15 minutes strict access-token-only Admin session (precedence over 48h cap)
}

/**
 * Computes initial `sessionStartedAt` and `sessionExpiresAt` bounds for a new login.
 * Non-admin sessions are capped at `login_time + 48 hours`; admin sessions honor their
 * stricter short-lived access-token lifetime.
 */
export function createSessionCapBounds(
  role: UserRole,
  nowMs: number = Date.now()
): { sessionStartedAt: number; sessionExpiresAt: number; ttlSeconds: number } {
  const ttlSeconds =
    role === "ADMIN"
      ? Math.min(getAdminAccessTtlSeconds(), SESSION_HARD_CAP_SECONDS)
      : SESSION_HARD_CAP_SECONDS;
  return {
    sessionStartedAt: nowMs,
    sessionExpiresAt: nowMs + ttlSeconds * 1000,
    ttlSeconds,
  };
}

/**
 * Returns remaining seconds before the hard session cap expires, or 0 if expired.
 */
export function getRemainingCapSeconds(
  sessionExpiresAt: number | undefined,
  nowMs: number = Date.now()
): number {
  if (typeof sessionExpiresAt !== "number" || !Number.isFinite(sessionExpiresAt)) {
    return 0;
  }
  return Math.max(0, Math.floor((sessionExpiresAt - nowMs) / 1000));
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
  const defaultTtl =
    payload.role === "ADMIN"
      ? getAdminAccessTtlSeconds()
      : USER_ACCESS_TTL_SECONDS;
  let ttl =
    typeof ttlOverrideSeconds === "number" && ttlOverrideSeconds > 0
      ? Math.floor(ttlOverrideSeconds)
      : defaultTtl;

  // Never issue an access token extending beyond the 48-hour hard cap
  if (typeof payload.sessionExpiresAt === "number") {
    const remCap = getRemainingCapSeconds(payload.sessionExpiresAt);
    if (remCap <= 0) {
      throw new Error("Session 48-hour hard cap has expired.");
    }
    ttl = Math.min(ttl, remCap);
  }

  return new SignJWT({
    purpose: "access_session",
    username: payload.username,
    email: payload.email,
    role: payload.role,
    displayName: payload.displayName,
    teamId: payload.teamId,
    twoFactorVerified: payload.twoFactorVerified,
    sessionStartedAt: payload.sessionStartedAt,
    sessionExpiresAt: payload.sessionExpiresAt,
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
    if (
      payload.purpose === "session_refresh" ||
      payload.purpose === "admin_2fa_challenge" ||
      payload.purpose === "session_hard_cap"
    ) {
      return null;
    }
    if (isSessionRevoked(payload.sub, payload.iat)) {
      return null;
    }
    const sessionStartedAt =
      typeof payload.sessionStartedAt === "number"
        ? payload.sessionStartedAt
        : undefined;
    const sessionExpiresAt =
      typeof payload.sessionExpiresAt === "number"
        ? payload.sessionExpiresAt
        : undefined;

    if (typeof sessionExpiresAt === "number" && Date.now() >= sessionExpiresAt) {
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
      sessionStartedAt,
      sessionExpiresAt,
    };
  } catch {
    return null;
  }
}

/**
 * Issues a signed server-side hard-cap token stored in an HttpOnly cookie
 * recording `session_started_at` and `session_expires_at` (cannot be tampered with by clients).
 */
export async function signSessionCapToken(
  cap: SessionCapPayload
): Promise<string> {
  const remainingSec = Math.max(1, getRemainingCapSeconds(cap.sessionExpiresAt));
  return new SignJWT({
    purpose: "session_hard_cap",
    role: cap.role,
    sessionStartedAt: cap.sessionStartedAt,
    sessionExpiresAt: cap.sessionExpiresAt,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(cap.sub)
    .setIssuedAt()
    .setExpirationTime(`${remainingSec}s`)
    .sign(await getJwtSecretBytes());
}

export async function verifySessionCapToken(
  token: string
): Promise<SessionCapPayload | null> {
  try {
    const { payload } = await jwtVerify(token, await getJwtSecretBytes(), {
      algorithms: ["HS256"],
    });
    if (
      !payload.sub ||
      payload.purpose !== "session_hard_cap" ||
      typeof payload.role !== "string" ||
      typeof payload.sessionStartedAt !== "number" ||
      typeof payload.sessionExpiresAt !== "number"
    ) {
      return null;
    }
    if (isSessionRevoked(payload.sub, payload.iat)) {
      return null;
    }
    if (Date.now() >= payload.sessionExpiresAt) {
      return null;
    }
    return {
      sub: payload.sub,
      role: payload.role as UserRole,
      sessionStartedAt: payload.sessionStartedAt,
      sessionExpiresAt: payload.sessionExpiresAt,
    };
  } catch {
    return null;
  }
}

/**
 * Issues a rotating refresh token strictly bounded by the original 48-hour hard cap.
 * Admin sessions are access-token-only and must NEVER receive a refresh token.
 */
export async function signRefreshToken(
  payload: SessionPayload,
  capBounds?: { sessionStartedAt?: number; sessionExpiresAt?: number }
): Promise<string> {
  if (payload.role === "ADMIN") {
    throw new Error("Admin accounts are strictly access-token-only and cannot receive refresh tokens.");
  }
  const nowMs = Date.now();
  const sessionStartedAt =
    capBounds?.sessionStartedAt ?? payload.sessionStartedAt ?? nowMs;
  const sessionExpiresAt =
    capBounds?.sessionExpiresAt ??
    payload.sessionExpiresAt ??
    sessionStartedAt + SESSION_HARD_CAP_MS;

  const remainingSec = getRemainingCapSeconds(sessionExpiresAt, nowMs);
  if (remainingSec <= 0) {
    throw new Error("Session 48-hour hard cap has expired; refresh denied.");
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
    sessionStartedAt,
    sessionExpiresAt,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(payload.sub)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${Math.min(USER_REFRESH_TTL_SECONDS, remainingSec)}s`)
    .sign(await getJwtSecretBytes());
}

/**
 * Verifies a rotating refresh token for non-ADMIN users. Strictly rejects ADMIN tokens
 * and any token whose original 48-hour hard cap has elapsed.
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
    const sessionStartedAt =
      typeof payload.sessionStartedAt === "number"
        ? payload.sessionStartedAt
        : typeof payload.iat === "number"
          ? payload.iat * 1000
          : Date.now();
    const sessionExpiresAt =
      typeof payload.sessionExpiresAt === "number"
        ? payload.sessionExpiresAt
        : sessionStartedAt + SESSION_HARD_CAP_MS;

    if (Date.now() >= sessionExpiresAt) {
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
      sessionStartedAt,
      sessionExpiresAt,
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
  role?: UserRole,
  maxAgeOverride?: number
): void {
  const defaultMaxAge =
    role === "ADMIN" ? getAdminAccessTtlSeconds() : USER_ACCESS_TTL_SECONDS;
  const maxAge =
    typeof maxAgeOverride === "number" && maxAgeOverride > 0
      ? Math.min(defaultMaxAge, Math.floor(maxAgeOverride))
      : defaultMaxAge;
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
  requestUrl?: string,
  maxAgeOverride?: number
): void {
  const maxAge =
    typeof maxAgeOverride === "number" && maxAgeOverride > 0
      ? Math.min(USER_REFRESH_TTL_SECONDS, Math.floor(maxAgeOverride))
      : USER_REFRESH_TTL_SECONDS;
  response.cookies.set(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: shouldUseSecureCookie(requestUrl),
    sameSite: "lax",
    path: "/",
    maxAge,
  });
}

export function attachSessionCapCookie(
  response: NextResponse,
  token: string,
  maxAgeSeconds: number,
  requestUrl?: string
): void {
  response.cookies.set(SESSION_CAP_COOKIE_NAME, token, {
    httpOnly: true,
    secure: shouldUseSecureCookie(requestUrl),
    sameSite: "lax",
    path: "/",
    maxAge: Math.max(1, Math.min(SESSION_HARD_CAP_SECONDS, Math.floor(maxAgeSeconds))),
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

export function clearGuestFirstSeenCookie(
  response: NextResponse,
  requestUrl?: string
): void {
  response.cookies.set(GUEST_FIRST_SEEN_COOKIE, "", {
    httpOnly: true,
    secure: shouldUseSecureCookie(requestUrl),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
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
  response.cookies.set(SESSION_CAP_COOKIE_NAME, "", {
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

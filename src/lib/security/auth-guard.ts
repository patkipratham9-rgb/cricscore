import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  getAdminAccessTtlSeconds,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/security/jwt";
import { createClient as createSupabaseServerClient } from "@/lib/supabase/server";
import { supabaseUserToSessionPayload } from "@/lib/supabase/rbac";
import { findUserById, getTeamById } from "@/lib/store";
import type { SessionPayload, UserRole } from "@/types";

function decodeJwtExpUnverified(jwt?: string): number | undefined {
  if (!jwt) return undefined;
  const parts = jwt.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = Buffer.from(normalized, "base64").toString("utf8");
    const parsed = JSON.parse(json) as { exp?: unknown };
    return typeof parsed.exp === "number" ? parsed.exp : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Verifies the caller via Supabase Auth (`supabase.auth.getUser()`, never `getSession()`)
 * and extracts RBAC role strictly from `user.app_metadata.role` (never `user_metadata`).
 *
 * When `strictNoRefresh` is true (used for `/admin/**` and `/api/admin/**`),
 * prevents silent token refresh if the access token has already expired.
 */
export async function getSupabaseAuthSession(options?: {
  strictNoRefresh?: boolean;
}): Promise<SessionPayload | null> {
  try {
    const cookieStore = await cookies();
    const strictNoRefresh = Boolean(options?.strictNoRefresh);

    // Inspect incoming Supabase auth cookie access-token exp before calling getUser()
    // so expired Admin access tokens are NEVER silently refreshed on admin endpoints.
    let incomingSbExp: number | undefined;
    const sbAuthCookie = cookieStore
      .getAll()
      .find((c) => c.name.startsWith("sb-") && c.name.includes("auth-token"));
    if (sbAuthCookie?.value) {
      try {
        const raw = sbAuthCookie.value.startsWith("base64-")
          ? Buffer.from(sbAuthCookie.value.slice(7), "base64").toString("utf8")
          : sbAuthCookie.value;
        const parsed = JSON.parse(raw) as { access_token?: string; expires_at?: number };
        incomingSbExp =
          typeof parsed.expires_at === "number"
            ? parsed.expires_at
            : decodeJwtExpUnverified(parsed.access_token);
      } catch {
        // Ignore chunked/non-JSON cookie format; getUser() handles verification
      }
    }

    if (
      strictNoRefresh &&
      typeof incomingSbExp === "number" &&
      incomingSbExp * 1000 <= Date.now()
    ) {
      return null;
    }

    const supabase = await createSupabaseServerClient({
      readOnlyCookies: strictNoRefresh,
    });
    if (!supabase) return null;

    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) return null;

    const session = supabaseUserToSessionPayload(user);
    if (typeof incomingSbExp === "number") {
      session.exp = incomingSbExp;
    } else if (session.role === "ADMIN") {
      session.exp = Math.floor(Date.now() / 1000) + getAdminAccessTtlSeconds();
    }

    if (session.role === "TEAM" && session.teamId) {
      const team = await getTeamById(session.teamId);
      if (!team) return null;
    }

    return session;
  } catch {
    return null;
  }
}

/**
 * Resolves the authenticated session on the server:
 * 1. Verifies `@supabase/ssr` cookie tokens via `supabase.auth.getUser()` + `app_metadata.role`.
 * 2. Falls back to CricScore's signed HTTP-only `apex_session` JWT cookie and active account lookup.
 */
export async function getServerSession(options?: {
  strictNoRefresh?: boolean;
}): Promise<SessionPayload | null> {
  const supabaseSession = await getSupabaseAuthSession(options);
  if (supabaseSession) {
    return supabaseSession;
  }

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const session = await verifySessionToken(token);
  if (!session) return null;

  if (typeof session.exp === "number" && session.exp * 1000 <= Date.now()) {
    return null;
  }

  // Verify the backing account still exists and is active (revokes deleted referees/teams immediately)
  const user = await findUserById(session.sub);
  if (!user || !user.is_active || user.role !== session.role) {
    return null;
  }

  if (session.role === "TEAM" && session.teamId) {
    const team = await getTeamById(session.teamId);
    if (!team) return null;
  }

  return session;
}

/**
 * Server-side RBAC guard for mutating and sensitive API route handlers:
 * - Calls `supabase.auth.getUser()` (never `getSession()`) via `getServerSession()`.
 * - For ADMIN-only routes, enforces strict access-token-only non-refreshing verification.
 * - Returns `401 Unauthorized` when unauthenticated or access token has expired.
 * - Enforces role checks strictly from `user.app_metadata.role` (never `user_metadata`),
 *   returning `403 Forbidden` if the caller lacks permission.
 */
export async function requireRole(
  allowedRoles: UserRole[]
): Promise<{ session: SessionPayload } | { error: NextResponse }> {
  const isAdminOnlyGuard =
    allowedRoles.length === 1 && allowedRoles[0] === "ADMIN";
  const session = await getServerSession({ strictNoRefresh: isAdminOnlyGuard });

  if (!session) {
    return {
      error: NextResponse.json(
        {
          error: isAdminOnlyGuard
            ? "Admin session expired or missing. Please sign in again."
            : "Authentication required.",
          code: isAdminOnlyGuard ? "ADMIN_SESSION_EXPIRED" : "AUTH_REQUIRED",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }

  if (session.role === "ADMIN" && !session.twoFactorVerified) {
    return {
      error: NextResponse.json(
        { error: "Verification required." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }

  if (!allowedRoles.includes(session.role)) {
    return {
      error: NextResponse.json(
        { error: "Access denied." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }

  return { session };
}

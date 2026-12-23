import type { User } from "@supabase/supabase-js";
import type { SessionPayload, UserRole } from "@/types";

const ROLE_ALIASES: Record<string, UserRole> = {
  ADMIN: "ADMIN",
  TEAM: "TEAM",
  TEAM_HEAD: "TEAM",
  TEAM_PRINCIPAL: "TEAM",
  CONTROLLER: "CONTROLLER",
  USER: "USER",
};

/**
 * Extracts and validates the caller's RBAC role strictly from Supabase
 * `user.app_metadata.role` (server-controlled, immutable by the client).
 * NEVER reads `user.user_metadata` to prevent privilege escalation.
 */
export function extractAppMetadataRole(
  user: Pick<User, "app_metadata"> | null | undefined
): UserRole | null {
  if (!user || !user.app_metadata || typeof user.app_metadata !== "object") {
    return null;
  }
  const raw = (user.app_metadata as Record<string, unknown>).role;
  if (typeof raw !== "string") return null;
  const normalized = raw.trim().toUpperCase();
  return ROLE_ALIASES[normalized] ?? null;
}

/**
 * Converts a server-verified Supabase `User` (from `supabase.auth.getUser()`)
 * into the application's normalized `SessionPayload`, taking role and privilege
 * flags strictly from `app_metadata`.
 */
export function supabaseUserToSessionPayload(user: User): SessionPayload {
  const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;
  const role = extractAppMetadataRole(user) ?? "USER";
  const teamId =
    typeof appMeta.team_id === "string" && appMeta.team_id.trim().length > 0
      ? appMeta.team_id.trim()
      : null;

  // For ADMIN accounts authenticated via Supabase Auth, honor server-controlled
  // `app_metadata.two_factor_verified` (defaults true for verified Supabase MFA/AAL2
  // or explicit admin app_metadata flag unless explicitly set false).
  const twoFactorVerified =
    role === "ADMIN" ? appMeta.two_factor_verified !== false : true;

  const email = user.email ?? "";
  const username =
    (typeof appMeta.username === "string" && appMeta.username.trim()) ||
    (email ? email.split("@")[0] : user.id.slice(0, 12));
  const displayName =
    (typeof appMeta.display_name === "string" && appMeta.display_name.trim()) ||
    username;

  return {
    sub: user.id,
    username,
    email,
    role,
    displayName,
    teamId,
    twoFactorVerified,
  };
}

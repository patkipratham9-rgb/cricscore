import { NextResponse } from "next/server";
import { requireRole } from "@/lib/security/auth-guard";
import { getAdminAccessTtlSeconds } from "@/lib/security/jwt";

export const dynamic = "force-dynamic";

/**
 * Strict, non-refreshing Admin session status probe.
 * Returns the exact server-side access-token expiry timestamp so the Admin UI
 * can display an accurate 60-second countdown without extending the session.
 */
export async function GET() {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  const { session } = guard;
  const serverNowMs = Date.now();
  const expiresAtMs =
    typeof session.exp === "number"
      ? session.exp * 1000
      : serverNowMs + getAdminAccessTtlSeconds() * 1000;
  const remainingSeconds = Math.max(
    0,
    Math.floor((expiresAtMs - serverNowMs) / 1000)
  );

  if (remainingSeconds <= 0) {
    return NextResponse.json(
      {
        error: "Admin session expired. Sign in again to continue.",
        code: "ADMIN_SESSION_EXPIRED",
      },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  return NextResponse.json(
    {
      authenticated: true,
      role: session.role,
      exp: Math.floor(expiresAtMs / 1000),
      expiresAtMs,
      serverNowMs,
      remainingSeconds,
    },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
  );
}

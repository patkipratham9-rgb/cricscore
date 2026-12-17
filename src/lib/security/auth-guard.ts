import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/security/jwt";
import { findUserById, getTeamById } from "@/lib/store";
import type { SessionPayload, UserRole } from "@/types";

export async function getServerSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const session = await verifySessionToken(token);
  if (!session) return null;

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

export async function requireRole(
  allowedRoles: UserRole[]
): Promise<{ session: SessionPayload } | { error: NextResponse }> {
  const session = await getServerSession();
  if (!session) {
    return {
      error: NextResponse.json(
        { error: "Authentication required." },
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

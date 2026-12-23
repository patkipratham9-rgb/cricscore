import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  GUEST_FIRST_SEEN_COOKIE,
  parseGuestFirstSeenMs,
} from "@/lib/guest-session";
import { getServerSession } from "@/lib/security/auth-guard";
import { findUserById, sanitizeUser } from "@/lib/store";

export async function GET() {
  const session = await getServerSession();
  if (!session) {
    const cookieStore = await cookies();
    const guestFirstSeenMs = parseGuestFirstSeenMs(
      cookieStore.get(GUEST_FIRST_SEEN_COOKIE)?.value
    );
    return NextResponse.json(
      {
        authenticated: false,
        user: null,
        session: null,
        guestFirstSeenMs,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const user = await findUserById(session.sub);
  return NextResponse.json(
    {
      authenticated: true,
      session: {
        sub: session.sub,
        username: session.username,
        role: session.role,
        displayName: session.displayName,
        teamId: session.teamId,
        twoFactorVerified: session.twoFactorVerified,
      },
      user: user ? sanitizeUser(user) : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

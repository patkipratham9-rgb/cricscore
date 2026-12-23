import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/security/auth-guard";
import { findUserById, sanitizeUser } from "@/lib/store";

export async function GET() {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { authenticated: false, user: null, session: null },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const user = await findUserById(session.sub);
  return NextResponse.json(
    {
      authenticated: true,
      session,
      user: user ? sanitizeUser(user) : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

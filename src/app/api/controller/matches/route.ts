import { NextResponse } from "next/server";
import { requireRole } from "@/lib/security/auth-guard";
import {
  listBallEvents,
  listMatches,
  listPlayers,
  listTeams,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireRole(["CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  const { session } = guard;
  const [allMatches, teams, players] = await Promise.all([
    listMatches(),
    listTeams(),
    listPlayers(),
  ]);

  const matches =
    session.role === "ADMIN"
      ? allMatches
      : allMatches.filter((m) => m.controller_user_id === session.sub);

  const ballsByMatch: Record<string, Awaited<ReturnType<typeof listBallEvents>>> = {};
  await Promise.all(
    matches.map(async (m) => {
      ballsByMatch[m.id] = await listBallEvents(m.id, 300);
    })
  );

  return NextResponse.json(
    {
      matches,
      teams,
      players,
      ballsByMatch,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        Pragma: "no-cache",
      },
    }
  );
}

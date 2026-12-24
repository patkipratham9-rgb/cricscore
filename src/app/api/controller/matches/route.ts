import { NextResponse } from "next/server";
import { requireRole } from "@/lib/security/auth-guard";
import {
  listBallEventsByMatchIds,
  listMatches,
  listMatchSubstitutionsByMatchIds,
  listPlayers,
  listTeams,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireRole(["CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  const { session } = guard;
  const [allMatches, rawTeams, rawPlayers] = await Promise.all([
    listMatches(),
    listTeams(),
    listPlayers(),
  ]);

  const matches =
    session.role === "ADMIN"
      ? allMatches
      : allMatches.filter((m) => m.controller_user_id === session.sub);

  // Batched .in() queries eliminate N+1 per-match fetches
  const matchIds = matches.map((m) => m.id);
  const [ballsByMatch, substitutionsByMatch] = await Promise.all([
    listBallEventsByMatchIds(matchIds, 300),
    listMatchSubstitutionsByMatchIds(matchIds),
  ]);

  // Scrub private contact PII not required by the scoring console
  const teams = rawTeams.map((t) => ({
    ...t,
    principal_email: "",
    principal_phone: "",
  }));
  const players = rawPlayers.map((p) => ({
    ...p,
    contact_email: undefined,
    contact_phone: undefined,
    date_of_birth: undefined,
    registered_by_user_id: undefined,
  }));

  return NextResponse.json(
    {
      matches,
      teams,
      players,
      ballsByMatch,
      substitutionsByMatch,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        Pragma: "no-cache",
      },
    }
  );
}

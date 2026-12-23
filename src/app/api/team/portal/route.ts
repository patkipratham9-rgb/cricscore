import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import {
  computeAuctionCompletionState,
  getTeamById,
  getTournamentConfig,
  listAuctionBids,
  listBallEvents,
  listMatches,
  listPlayers,
  listPlayerTournamentRecords,
  listTeams,
  mergePlayersWithTournamentRecords,
  updateTeam,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const teamProfilePatchSchema = z.object({
  teamId: z.string().uuid().optional(),
  motto: z.string().max(200).optional(),
  principal_name: z.string().min(2).max(120).optional(),
  principal_email: z.string().max(160).optional(),
  principal_phone: z.string().max(40).optional(),
  coaching_staff: z
    .array(
      z.object({
        name: z.string().min(1).max(100),
        role: z.string().min(1).max(80),
        experience: z.string().max(40),
      })
    )
    .max(20)
    .optional(),
});

export async function GET(request: NextRequest) {
  const guard = await requireRole(["TEAM", "ADMIN"]);
  if ("error" in guard) return guard.error;

  const { session } = guard;
  const requestedTeamId = request.nextUrl.searchParams.get("teamId");
  const allTeams = await listTeams();

  const effectiveTeamId =
    session.role === "TEAM"
      ? session.teamId
      : requestedTeamId || allTeams[0]?.id || null;

  if (!effectiveTeamId) {
    return NextResponse.json(
      { error: "No team associated with this account." },
      { status: 404 }
    );
  }

  const [config, team, rawPlayers, allMatches, allBids, tournamentRecords] =
    await Promise.all([
      getTournamentConfig(),
      getTeamById(effectiveTeamId),
      listPlayers(),
      listMatches(),
      listAuctionBids(),
      listPlayerTournamentRecords(),
    ]);

  if (!team) {
    return NextResponse.json({ error: "Team not found." }, { status: 404 });
  }

  const allPlayers = mergePlayersWithTournamentRecords(
    rawPlayers,
    tournamentRecords
  );

  const squad = allPlayers.filter((p) => p.team_id === team.id);
  const teamMatches = allMatches.filter(
    (m) => m.team_a_id === team.id || m.team_b_id === team.id
  );

  // Detect active TOSS / LIVE / INNINGS_BREAK match for this team
  const activeMatch =
    teamMatches.find(
      (m) => m.status === "LIVE" || m.status === "TOSS" || m.status === "INNINGS_BREAK"
    ) ?? null;

  let activeMatchBalls = [] as Awaited<ReturnType<typeof listBallEvents>>;
  let opponentTeam = null as (typeof allTeams)[number] | null;
  let opponentSquad = [] as typeof allPlayers;

  if (activeMatch) {
    const oppId =
      activeMatch.team_a_id === team.id
        ? activeMatch.team_b_id
        : activeMatch.team_a_id;
    const rawOppTeam = allTeams.find((t) => t.id === oppId) ?? null;
    opponentTeam = rawOppTeam
      ? { ...rawOppTeam, principal_email: "", principal_phone: "" }
      : null;
    opponentSquad = allPlayers
      .filter((p) => p.team_id === oppId)
      .map((p) => ({
        ...p,
        contact_email: undefined,
        contact_phone: undefined,
        date_of_birth: undefined,
        registered_by_user_id: undefined,
      }));
    activeMatchBalls = await listBallEvents(activeMatch.id, 300);
  }

  const auctionState = computeAuctionCompletionState(config, allPlayers);
  const activeAuctionPlayer = auctionState.activePlayer
    ? {
        ...auctionState.activePlayer,
        contact_email: undefined,
        contact_phone: undefined,
        date_of_birth: undefined,
        registered_by_user_id: undefined,
      }
    : null;
  const activeAuctionBid = activeAuctionPlayer
    ? allBids.find(
        (b) => b.player_id === activeAuctionPlayer.id && b.status === "ACTIVE"
      ) || null
    : null;
  const leadingAuctionTeam = activeAuctionBid
    ? allTeams.find((t) => t.id === activeAuctionBid.team_id) || null
    : null;

  return NextResponse.json(
    {
      team,
      squad,
      teamMatches,
      activeMatch,
      activeMatchBalls,
      opponentTeam,
      opponentSquad,
      allTeams: session.role === "ADMIN" ? allTeams : [team],
      auctionTicker: {
        auctionLive: auctionState.auctionLive,
        auctionCompleted: auctionState.auctionCompleted,
        remainingPoolCount: auctionState.remainingPoolCount,
        soldCount: auctionState.soldCount,
        unsoldCount: auctionState.unsoldCount,
        totalApprovedCount: auctionState.totalApprovedCount,
        activePlayer: activeAuctionPlayer,
        highestBidAmount: activeAuctionBid ? activeAuctionBid.bid_amount : null,
        leadingTeamName: leadingAuctionTeam?.name || null,
        leadingTeamCode: leadingAuctionTeam?.short_code || null,
      },
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        Pragma: "no-cache",
      },
    }
  );
}

export async function PATCH(request: NextRequest) {
  const guard = await requireRole(["TEAM", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = teamProfilePatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid team profile update." },
        { status: 400 }
      );
    }

    const { session } = guard;
    const targetTeamId =
      session.role === "TEAM" ? session.teamId : parsed.data.teamId;
    if (!targetTeamId) {
      return NextResponse.json({ error: "Team ID is required." }, { status: 400 });
    }

    const { teamId: _ignored, ...patch } = parsed.data;
    void _ignored;

    const updated = await updateTeam(targetTeamId, patch);
    if (!updated) {
      return NextResponse.json({ error: "Team not found." }, { status: 404 });
    }
    return NextResponse.json({ team: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update team profile." },
      { status: 400 }
    );
  }
}

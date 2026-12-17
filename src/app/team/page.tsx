import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TeamPortalClient, type TeamPortalPayload } from "@/components/TeamPortalClient";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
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
} from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Team Operations Portal & Player Analytics",
  description:
    "Manage franchise profile, coaching staff, player performance graphs, Playing XI roster, auction purse, and live team match scoreboard.",
  alternates: {
    canonical: buildCanonicalUrl("/team"),
  },
  robots: { index: false, follow: false },
};

export default async function TeamPortalPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/login?next=/team&reason=auth_required");
  }
  if (session.role !== "TEAM" && session.role !== "ADMIN") {
    redirect("/dashboard");
  }
  if (session.role === "ADMIN" && !session.twoFactorVerified) {
    redirect("/login?next=/team&reason=admin_2fa_required");
  }

  const [config, allTeams, rawPlayers, allMatches, allBids, tournamentRecords] =
    await Promise.all([
      getTournamentConfig(),
      listTeams(),
      listPlayers(),
      listMatches(),
      listAuctionBids(),
      listPlayerTournamentRecords(),
    ]);

  const allPlayers = mergePlayersWithTournamentRecords(
    rawPlayers,
    tournamentRecords
  );

  const effectiveTeamId =
    session.role === "TEAM" ? session.teamId : allTeams[0]?.id || null;
  const team = effectiveTeamId ? await getTeamById(effectiveTeamId) : null;

  if (!team) {
    redirect("/dashboard");
  }

  const squad = allPlayers.filter((p) => p.team_id === team.id);
  const teamMatches = allMatches.filter(
    (m) => m.team_a_id === team.id || m.team_b_id === team.id
  );
  const activeMatch =
    teamMatches.find(
      (m) =>
        m.status === "LIVE" || m.status === "TOSS" || m.status === "INNINGS_BREAK"
    ) ?? null;

  const oppId = activeMatch
    ? activeMatch.team_a_id === team.id
      ? activeMatch.team_b_id
      : activeMatch.team_a_id
    : null;

  const opponentTeam = oppId
    ? allTeams.find((t) => t.id === oppId) ?? null
    : null;
  const opponentSquad = oppId
    ? allPlayers.filter((p) => p.team_id === oppId)
    : [];
  const activeMatchBalls = activeMatch
    ? await listBallEvents(activeMatch.id, 300)
    : [];

  const auctionState = computeAuctionCompletionState(config, allPlayers);
  const activeAuctionPlayer = auctionState.activePlayer;
  const activeAuctionBid = activeAuctionPlayer
    ? allBids.find(
        (b) => b.player_id === activeAuctionPlayer.id && b.status === "ACTIVE"
      ) || null
    : null;
  const leadingAuctionTeam = activeAuctionBid
    ? allTeams.find((t) => t.id === activeAuctionBid.team_id) || null
    : null;

  const initialData: TeamPortalPayload = {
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
  };

  return (
    <TeamPortalClient
      session={session}
      initialData={initialData}
      tournamentName={config.tournament_name}
    />
  );
}

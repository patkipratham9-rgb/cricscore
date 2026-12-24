import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ControllerClient } from "@/components/ControllerClient";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
import {
  getTournamentConfig,
  listBallEventsByMatchIds,
  listMatches,
  listMatchSubstitutionsByMatchIds,
  listPlayers,
  listTeams,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Match Controller Live Scoring Deck",
  description:
    "Official ball-by-ball live scoring deck for Match Controllers: coin toss, runs, wickets, extras, undo last ball, innings switch, and match completion.",
  alternates: {
    canonical: buildCanonicalUrl("/controller"),
  },
  robots: { index: false, follow: false },
};

export default async function ControllerPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/login?next=/controller&reason=auth_required");
  }
  if (session.role !== "CONTROLLER" && session.role !== "ADMIN") {
    redirect("/dashboard");
  }
  if (session.role === "ADMIN" && !session.twoFactorVerified) {
    redirect("/login?next=/controller&reason=admin_2fa_required");
  }

  const [config, allMatches, teams, players] = await Promise.all([
    getTournamentConfig(),
    listMatches(),
    listTeams(),
    listPlayers(),
  ]);

  const assignedMatches =
    session.role === "ADMIN"
      ? allMatches
      : allMatches.filter((m) => m.controller_user_id === session.sub);

  // Batched .in() queries eliminate N+1 per-match fetches
  const assignedIds = assignedMatches.map((m) => m.id);
  const [ballsByMatch, substitutionsByMatch] = await Promise.all([
    listBallEventsByMatchIds(assignedIds, 300),
    listMatchSubstitutionsByMatchIds(assignedIds),
  ]);

  const safeTeams = teams.map((t) => ({
    ...t,
    principal_email: "",
    principal_phone: "",
  }));
  const safePlayers = players.map((p) => ({
    ...p,
    contact_email: undefined,
    contact_phone: undefined,
    date_of_birth: undefined,
    registered_by_user_id: undefined,
  }));

  return (
    <ControllerClient
      session={session}
      tournamentName={config.tournament_name}
      initialData={{
        matches: assignedMatches,
        teams: safeTeams,
        players: safePlayers,
        ballsByMatch,
        substitutionsByMatch,
      }}
    />
  );
}

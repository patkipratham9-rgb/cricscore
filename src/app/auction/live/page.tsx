import type { Metadata } from "next";
import {
  UserAuctionViewClient,
  type UserRegistrationBadge,
} from "@/components/UserAuctionViewClient";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
import { getAuctionConsoleSnapshot, listPlayers, listTeams } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Live Auction Room",
  description:
    "Watch the live CricScore franchise player auction, track real-time Phase 1 Playing XI quotas, team purses, and your personal registered player lot status.",
  alternates: {
    canonical: buildCanonicalUrl("/auction/live"),
  },
};

export default async function UserAuctionLivePage() {
  const [session, snapshot, allPlayers, allTeams] = await Promise.all([
    getServerSession(),
    getAuctionConsoleSnapshot(),
    listPlayers(),
    listTeams(),
  ]);

  const teamMap = new Map(allTeams.map((t) => [t.id, t]));

  const safeSnapshot = {
    ...snapshot,
    teams: snapshot.teams.map((t) => ({
      ...t,
      principal_email: "",
      principal_phone: "",
    })),
    players: snapshot.players.map((p) => ({
      ...p,
      contact_phone: undefined,
      contact_email: undefined,
      date_of_birth: undefined,
      registered_by_user_id: undefined,
    })),
    activePlayer: snapshot.activePlayer
      ? {
          ...snapshot.activePlayer,
          contact_phone: undefined,
          contact_email: undefined,
          date_of_birth: undefined,
          registered_by_user_id: undefined,
        }
      : null,
    activeBids: snapshot.activeBids.map((b) => ({
      ...b,
      placed_by_user_id: null,
    })),
    highestActiveBid: snapshot.highestActiveBid
      ? { ...snapshot.highestActiveBid, placed_by_user_id: null }
      : null,
  };

  const myRegistrations: UserRegistrationBadge[] = session
    ? allPlayers
        .filter((p) => {
          if (p.registered_by_user_id && p.registered_by_user_id === session.sub) {
            return true;
          }
          if (
            session.email &&
            p.contact_email &&
            p.contact_email.trim().toLowerCase() ===
              session.email.trim().toLowerCase()
          ) {
            return true;
          }
          return false;
        })
        .map((p) => {
          const team = p.team_id ? teamMap.get(p.team_id) || null : null;
          return {
            id: p.id,
            reference_id: `REG-${p.id.slice(0, 8).toUpperCase()}`,
            name: p.name,
            photo_url: p.photo_url || "",
            role: p.role,
            jersey_number: p.jersey_number,
            registration_status: p.registration_status || "APPROVED",
            auction_status: p.auction_status,
            base_price: p.base_price,
            sold_price: p.sold_price || p.auction_price || 0,
            team: team
              ? {
                  id: team.id,
                  name: team.name,
                  short_code: team.short_code,
                  logo_url: team.logo_url,
                  primary_color: team.primary_color,
                }
              : null,
          };
        })
    : [];

  return (
    <UserAuctionViewClient
      session={session}
      initialSnapshot={safeSnapshot}
      initialMyRegistrations={myRegistrations}
    />
  );
}

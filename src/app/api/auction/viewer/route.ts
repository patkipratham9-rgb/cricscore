import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/security/auth-guard";
import { getAuctionConsoleSnapshot, listPlayers, listTeams } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [session, snapshot, allPlayers, allTeams] = await Promise.all([
      getServerSession(),
      getAuctionConsoleSnapshot(),
      listPlayers(),
      listTeams(),
    ]);

    const teamMap = new Map(allTeams.map((t) => [t.id, t]));

    // Strip private contact fields, team principal contact PII, and internal user IDs
    const safePlayers = snapshot.players.map((p) => ({
      ...p,
      contact_phone: undefined,
      contact_email: undefined,
      date_of_birth: undefined,
      registered_by_user_id: undefined,
    }));

    const safeActivePlayer = snapshot.activePlayer
      ? {
          ...snapshot.activePlayer,
          contact_phone: undefined,
          contact_email: undefined,
          date_of_birth: undefined,
          registered_by_user_id: undefined,
        }
      : null;

    const safeTeams = snapshot.teams.map((t) => ({
      ...t,
      principal_email: "",
      principal_phone: "",
    }));

    const safeBids = snapshot.activeBids.map((b) => ({
      ...b,
      placed_by_user_id: null,
    }));

    // Identify registrations belonging to the signed-in user (by user_id or verified email)
    const myRegistrations = session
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

    return NextResponse.json({
      snapshot: {
        ...snapshot,
        teams: safeTeams,
        players: safePlayers,
        activePlayer: safeActivePlayer,
        activeBids: safeBids,
        highestActiveBid: snapshot.highestActiveBid
          ? { ...snapshot.highestActiveBid, placed_by_user_id: null }
          : null,
      },
      myRegistrations,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to load live auction view.",
      },
      { status: 500 }
    );
  }
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  AccountSettingsClient,
  type UserPlayerReferenceItem,
  type UserTicketReferenceItem,
} from "@/components/AccountSettingsClient";
import { getServerSession } from "@/lib/security/auth-guard";
import {
  getTournamentConfig,
  listContactMessages,
  listPlayers,
  listTeams,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "User Panel · Account & Reference IDs",
  description:
    "View your CricScore Reference IDs, player auction registration status, cookie preferences, and account controls.",
  robots: { index: false, follow: false },
};

export default async function AccountSettingsPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/login?next=/account&reason=auth_required");
  }

  const [config, allPlayers, allTeams, allMessages] = await Promise.all([
    getTournamentConfig(),
    listPlayers(),
    listTeams(),
    listContactMessages(),
  ]);

  const teamMap = new Map(allTeams.map((t) => [t.id, t]));
  const normalizedEmail = session.email?.trim().toLowerCase() || "";

  const playerReferences: UserPlayerReferenceItem[] = allPlayers
    .filter((p) => {
      if (p.registered_by_user_id && p.registered_by_user_id === session.sub) {
        return true;
      }
      if (
        normalizedEmail &&
        p.contact_email &&
        p.contact_email.trim().toLowerCase() === normalizedEmail
      ) {
        return true;
      }
      return false;
    })
    .map((p) => {
      const team = p.team_id ? teamMap.get(p.team_id) || null : null;
      return {
        id: p.id,
        referenceId: `REG-${p.id.slice(0, 8).toUpperCase()}`,
        name: p.name,
        role: p.role,
        jerseyNumber: p.jersey_number,
        registrationStatus: p.registration_status || "APPROVED",
        auctionStatus: p.auction_status,
        basePrice: p.base_price,
        soldPrice: p.sold_price || p.auction_price || 0,
        teamName: team?.name || null,
        createdAt: p.created_at,
      };
    });

  const ticketReferences: UserTicketReferenceItem[] = allMessages
    .filter(
      (m) =>
        normalizedEmail &&
        m.email &&
        m.email.trim().toLowerCase() === normalizedEmail
    )
    .slice(0, 10)
    .map((m) => ({
      ticketCode: m.ticket_code,
      subject: m.subject,
      category: m.category,
      status: m.status || "OPEN",
      adminReply: m.admin_reply || "",
      updatedAt: m.updated_at || m.created_at,
    }));

  const accountReferenceId = `USR-${session.sub.slice(0, 8).toUpperCase()}`;

  return (
    <AccountSettingsClient
      session={session}
      tournamentName={config.tournament_name}
      accountReferenceId={accountReferenceId}
      playerReferences={playerReferences}
      ticketReferences={ticketReferences}
    />
  );
}

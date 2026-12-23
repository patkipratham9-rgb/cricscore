import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  AccountSettingsClient,
  type UserTicketReferenceItem,
} from "@/components/AccountSettingsClient";
import { getServerSession } from "@/lib/security/auth-guard";
import { getTournamentConfig, listUserSavedTickets } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Account & Privacy Settings",
  description:
    "Manage your CricScore account details, cookie preferences, and support tickets.",
  robots: { index: false, follow: false },
};

export default async function AccountSettingsPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/login?next=/account&reason=auth_required");
  }

  const [config, savedTickets] = await Promise.all([
    getTournamentConfig(),
    listUserSavedTickets(session.sub),
  ]);

  const ticketReferences: UserTicketReferenceItem[] = savedTickets.map((m) => ({
    ticketId: m.ticket_code,
    subject: m.subject,
    category: m.category,
    status: m.status || "OPEN",
    adminReply: m.admin_reply || "",
    updatedAt: m.updated_at || m.created_at,
  }));

  return (
    <AccountSettingsClient
      session={session}
      tournamentName={config.tournament_name}
      ticketReferences={ticketReferences}
    />
  );
}

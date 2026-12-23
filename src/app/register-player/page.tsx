import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  RegisterPlayerClient,
  type ExistingPlayerRegistration,
} from "@/components/RegisterPlayerClient";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
import {
  findActivePlayerRegistrationByUser,
  getTeamById,
  getTournamentConfig,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Player Auction Registration",
  description: "Apply for the CricScore player auction or track your Reference ID.",
  alternates: {
    canonical: buildCanonicalUrl("/register-player"),
  },
};

export default async function RegisterPlayerPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/login?next=/register-player&reason=auth_required");
  }

  const [config, activePlayer] = await Promise.all([
    getTournamentConfig(),
    findActivePlayerRegistrationByUser(session.sub),
  ]);

  let existingRegistration: ExistingPlayerRegistration | null = null;
  if (activePlayer) {
    const team = activePlayer.team_id
      ? await getTeamById(activePlayer.team_id)
      : null;
    const registrationId = activePlayer.id.slice(0, 8).toUpperCase();
    existingRegistration = {
      registrationId,
      referenceId: `REG-${registrationId}`,
      name: activePlayer.name,
      role: activePlayer.role,
      photoUrl: activePlayer.photo_url || "",
      registrationStatus: activePlayer.registration_status || "PENDING",
      auctionStatus: activePlayer.auction_status,
      basePrice: activePlayer.base_price,
      soldPrice: activePlayer.sold_price || activePlayer.auction_price || 0,
      contact: activePlayer.contact_email || activePlayer.contact_phone || "",
      teamName: team ? `${team.name} (${team.short_code})` : null,
    };
  }

  return (
    <RegisterPlayerClient
      session={session}
      tournamentName={config.tournament_name}
      initialExistingRegistration={existingRegistration}
    />
  );
}

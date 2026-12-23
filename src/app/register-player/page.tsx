import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RegisterPlayerClient } from "@/components/RegisterPlayerClient";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
import { getTournamentConfig } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Player Auction Registration",
  description:
    "Apply to enter the CricScore player auction pool. Upload your headshot photo, playing role, batting and bowling styles, and career statistics for Admin review.",
  alternates: {
    canonical: buildCanonicalUrl("/register-player"),
  },
  openGraph: {
    title: "Player Auction Registration | CricScore",
    description:
      "Register as a player for the live franchise auction with photo upload and official profile review.",
    url: buildCanonicalUrl("/register-player"),
  },
};

export default async function RegisterPlayerPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/login?next=/register-player&reason=auth_required");
  }

  const config = await getTournamentConfig();

  return (
    <RegisterPlayerClient
      session={session}
      tournamentName={config.tournament_name}
    />
  );
}

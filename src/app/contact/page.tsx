import type { Metadata } from "next";
import { ContactFormClient } from "@/components/ContactFormClient";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
import { getTournamentConfig } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Contact Tournament Operations & Support",
  description:
    "Reach the CricScore Tournament Desk for live scoring inquiries, franchise auction operations, media broadcast requests, or privacy support.",
  alternates: {
    canonical: buildCanonicalUrl("/contact"),
  },
  openGraph: {
    title: "Contact Tournament Operations & Support | CricScore",
    description:
      "Submit inquiries directly to the CricScore Tournament Operations Desk with instant ticket tracking.",
    url: buildCanonicalUrl("/contact"),
  },
};

export default async function ContactPage() {
  const [session, config] = await Promise.all([
    getServerSession(),
    getTournamentConfig(),
  ]);

  return (
    <ContactFormClient
      session={session}
      tournamentName={config.tournament_name}
    />
  );
}

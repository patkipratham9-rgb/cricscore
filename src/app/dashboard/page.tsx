import type { Metadata } from "next";
import { DashboardClient } from "@/components/DashboardClient";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
import { getPublicDashboardSnapshot } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Live Broadcast Hub & Tournament Standings",
  description:
    "Follow live ball-by-ball scores, Run vs Over graphs, real-time franchise auction bids, remaining purses, match schedule, points table, and tournament leaderboards.",
  alternates: {
    canonical: buildCanonicalUrl("/dashboard"),
  },
  openGraph: {
    title: "Live Broadcast Hub & Tournament Standings | Cricscore",
    description:
      "Real-time scores, Run vs Over graphs, live franchise auctions, points table, and player records.",
    url: buildCanonicalUrl("/dashboard"),
  },
};

export default async function DashboardPage() {
  const [snapshot, session] = await Promise.all([
    getPublicDashboardSnapshot(),
    getServerSession(),
  ]);

  return <DashboardClient initialSnapshot={snapshot} session={session} />;
}

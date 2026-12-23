import type { Metadata } from "next";
import { UserAuctionViewClient } from "@/components/UserAuctionViewClient";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
import { getPublicAuctionViewerPayload } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Live Auction Room",
  description: "Live CricScore player auction, franchise purses, and Playing XI quotas.",
  alternates: {
    canonical: buildCanonicalUrl("/auction/live"),
  },
};

export default async function UserAuctionLivePage() {
  const session = await getServerSession();
  const { snapshot, myRegistrations } = await getPublicAuctionViewerPayload(session);

  return (
    <UserAuctionViewClient
      session={session}
      initialSnapshot={snapshot}
      initialMyRegistrations={myRegistrations}
    />
  );
}

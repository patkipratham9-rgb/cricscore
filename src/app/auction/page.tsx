import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuctionConsoleClient } from "@/components/AuctionConsoleClient";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
import { getAuctionConsoleSnapshot } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Live Franchise Auction Controller Console",
  description:
    "Run live franchise player auctions with tiered bid increments, purse reserve checks, undo last bid, and atomic SOLD/UNSOLD hammer controls.",
  alternates: {
    canonical: buildCanonicalUrl("/auction"),
  },
  robots: { index: false, follow: false },
};

export default async function AuctionConsolePage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/login?next=/auction&reason=auth_required");
  }
  if (session.role !== "CONTROLLER" && session.role !== "ADMIN") {
    redirect("/dashboard");
  }
  if (session.role === "ADMIN" && !session.twoFactorVerified) {
    redirect("/login?next=/auction&reason=admin_2fa_required");
  }

  const snapshot = await getAuctionConsoleSnapshot();

  return <AuctionConsoleClient session={session} initialSnapshot={snapshot} />;
}

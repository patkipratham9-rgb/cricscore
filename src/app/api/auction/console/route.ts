import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/security/auth-guard";
import type { HighBandStep, LowBandStep } from "@/lib/auction";
import { getAuctionConsoleSnapshot } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireRole(["CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  const sp = request.nextUrl.searchParams;
  const customIncParam = sp.get("customIncrement");
  const customIncrement =
    customIncParam && !Number.isNaN(Number(customIncParam)) && Number(customIncParam) > 0
      ? Number(customIncParam)
      : null;

  const lowParam = Number(sp.get("lowBandStep"));
  const lowBandStep: LowBandStep | undefined =
    lowParam === 25_000 || lowParam === 50_000 ? lowParam : undefined;

  const highParam = Number(sp.get("highBandStep"));
  const highBandStep: HighBandStep | undefined =
    highParam === 250_000 || highParam === 500_000 ? highParam : undefined;

  const openingRaise = sp.get("openingRaise") === "true";

  const snapshot = await getAuctionConsoleSnapshot({
    customIncrement,
    lowBandStep,
    highBandStep,
    openingRaise,
  });
  return NextResponse.json(snapshot, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

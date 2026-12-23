import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { AuctionEligibilityError, placeAuctionBid } from "@/lib/store";

const bidSchema = z.object({
  playerId: z.string().uuid("Valid player ID required."),
  teamId: z.string().uuid("Valid team ID required.").optional(),
  bidAmount: z.number().int().positive("Bid amount must be positive."),
});

export async function POST(request: NextRequest) {
  const guard = await requireRole(["TEAM", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = bidSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid bid payload." },
        { status: 400 }
      );
    }

    const { session } = guard;
    const teamId =
      session.role === "TEAM" ? session.teamId : parsed.data.teamId;

    if (!teamId) {
      return NextResponse.json(
        { error: "Team ID is required to place a bid." },
        { status: 400 }
      );
    }

    const result = await placeAuctionBid({
      playerId: parsed.data.playerId,
      teamId,
      bidAmount: parsed.data.bidAmount,
      actorUserId: session.sub,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof AuctionEligibilityError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    const msg = err instanceof Error ? err.message : "Failed to place bid.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

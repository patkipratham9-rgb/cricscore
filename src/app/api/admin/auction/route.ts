import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import {
  finalizeAuctionPlayer,
  placeAuctionBid,
  putPlayerOnAuctionBlock,
} from "@/lib/store";

const auctionActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("PUT_ON_BLOCK"),
    playerId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("PLACE_BID"),
    playerId: z.string().uuid(),
    teamId: z.string().uuid(),
    bidAmount: z.number().int().positive(),
  }),
  z.object({
    action: z.literal("FINALIZE"),
    playerId: z.string().uuid(),
    outcome: z.enum(["SOLD", "UNSOLD"]),
  }),
]);

export async function POST(request: NextRequest) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = auctionActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid auction action." },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (data.action === "PUT_ON_BLOCK") {
      const player = await putPlayerOnAuctionBlock(data.playerId);
      return NextResponse.json({ player });
    }
    if (data.action === "PLACE_BID") {
      const result = await placeAuctionBid({
        playerId: data.playerId,
        teamId: data.teamId,
        bidAmount: data.bidAmount,
        actorUserId: guard.session.sub,
      });
      return NextResponse.json(result, { status: 201 });
    }
    const finalized = await finalizeAuctionPlayer(data.playerId, data.outcome);
    return NextResponse.json({ player: finalized });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Auction operation failed." },
      { status: 400 }
    );
  }
}

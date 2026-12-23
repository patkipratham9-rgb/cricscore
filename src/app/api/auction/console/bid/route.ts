import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import {
  AuctionEligibilityError,
  getAuctionConsoleSnapshot,
  placeAuctionBid,
  undoLastAuctionBid,
} from "@/lib/store";

const placeBidSchema = z.object({
  playerId: z.string().uuid(),
  teamId: z.string().uuid(),
  customIncrement: z.number().int().positive().nullable().optional(),
  lowBandStep: z.union([z.literal(25_000), z.literal(50_000)]).optional(),
  highBandStep: z.union([z.literal(250_000), z.literal(500_000)]).optional(),
  openingRaise: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const guard = await requireRole(["CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = placeBidSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid bid request." },
        { status: 400 }
      );
    }

    const bidOptions = {
      customIncrement: parsed.data.customIncrement ?? null,
      lowBandStep: parsed.data.lowBandStep,
      highBandStep: parsed.data.highBandStep,
      openingRaise: parsed.data.openingRaise,
    };

    const result = await placeAuctionBid({
      playerId: parsed.data.playerId,
      teamId: parsed.data.teamId,
      ...bidOptions,
      actorUserId: guard.session.sub,
    });

    const snapshot = await getAuctionConsoleSnapshot(bidOptions);
    return NextResponse.json({ ...result, snapshot }, { status: 201 });
  } catch (err) {
    if (err instanceof AuctionEligibilityError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to place bid." },
      { status: 400 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const guard = await requireRole(["CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const playerId = request.nextUrl.searchParams.get("playerId");
    if (!playerId) {
      return NextResponse.json(
        { error: "Player ID query parameter is required." },
        { status: 400 }
      );
    }

    const result = await undoLastAuctionBid(playerId);
    const snapshot = await getAuctionConsoleSnapshot();
    return NextResponse.json({ ...result, snapshot });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to undo last bid." },
      { status: 400 }
    );
  }
}

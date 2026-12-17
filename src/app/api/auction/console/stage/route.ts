import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { getAuctionConsoleSnapshot, putPlayerOnAuctionBlock } from "@/lib/store";

const stageSchema = z.object({
  playerId: z.string().uuid("Valid playerId required."),
});

export async function POST(request: NextRequest) {
  const guard = await requireRole(["CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = stageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid player ID." },
        { status: 400 }
      );
    }

    const player = await putPlayerOnAuctionBlock(parsed.data.playerId);
    const snapshot = await getAuctionConsoleSnapshot();
    return NextResponse.json({ player, snapshot });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to stage player." },
      { status: 400 }
    );
  }
}

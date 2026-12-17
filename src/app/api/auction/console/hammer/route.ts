import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { finalizeAuctionPlayer, getAuctionConsoleSnapshot } from "@/lib/store";

const hammerSchema = z.object({
  playerId: z.string().uuid(),
  outcome: z.enum(["SOLD", "UNSOLD"]),
});

export async function POST(request: NextRequest) {
  const guard = await requireRole(["CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = hammerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid hammer payload." },
        { status: 400 }
      );
    }

    const player = await finalizeAuctionPlayer(
      parsed.data.playerId,
      parsed.data.outcome
    );
    const snapshot = await getAuctionConsoleSnapshot();
    return NextResponse.json({ player, outcome: parsed.data.outcome, snapshot });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to finalize auction." },
      { status: 400 }
    );
  }
}

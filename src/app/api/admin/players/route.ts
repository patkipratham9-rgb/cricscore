import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { createPlayer, listPlayers } from "@/lib/store";

const createPlayerSchema = z.object({
  name: z.string().min(2).max(120),
  team_id: z.string().uuid().nullable().optional(),
  role: z.enum(["BATTER", "BOWLER", "ALL_ROUNDER", "WICKET_KEEPER"]),
  jersey_number: z.number().int().min(0).max(999).nullable().optional(),
  nationality: z.string().max(64).optional(),
  batting_style: z.string().max(64).optional(),
  bowling_style: z.string().max(64).optional(),
  base_price: z.number().int().min(0).optional(),
  auction_price: z.number().int().min(0).optional(),
  auction_status: z.enum(["UPCOMING", "ON_BLOCK", "SOLD", "UNSOLD"]).optional(),
  is_captain: z.boolean().optional(),
});

export async function GET() {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;
  const players = await listPlayers();
  return NextResponse.json({ players });
}

export async function POST(request: NextRequest) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = createPlayerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid player payload." },
        { status: 400 }
      );
    }
    const player = await createPlayer(parsed.data);
    return NextResponse.json({ player }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create player." },
      { status: 400 }
    );
  }
}

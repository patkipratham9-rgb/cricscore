import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { deletePlayer, removePlayerFromTeam, updatePlayer } from "@/lib/store";

const updatePlayerSchema = z.object({
  action: z.enum(["REMOVE_FROM_TEAM"]).optional(),
  refund_purse: z.boolean().optional(),
  name: z.string().min(2).max(120).optional(),
  photo_url: z.string().max(1000).optional(),
  age: z.number().int().min(10).max(75).nullable().optional(),
  date_of_birth: z.string().max(32).nullable().optional(),
  contact_phone: z.string().max(40).optional(),
  contact_email: z.string().max(160).optional(),
  batting_style: z.string().max(64).optional(),
  bowling_style: z.string().max(64).optional(),
  stats_summary: z.string().max(800).optional(),
  registration_status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  team_id: z.string().uuid().nullable().optional(),
  role: z.enum(["BATTER", "BOWLER", "ALL_ROUNDER", "WICKET_KEEPER"]).optional(),
  jersey_number: z.number().int().min(0).max(999).nullable().optional(),
  base_price: z.number().int().min(0).optional(),
  sold_price: z.number().int().min(0).optional(),
  auction_price: z.number().int().min(0).optional(),
  auction_status: z.enum(["POOL", "UPCOMING", "ON_BLOCK", "SOLD", "UNSOLD"]).optional(),
  is_captain: z.boolean().optional(),
  is_playing_xi: z.boolean().optional(),
  runs_scored: z.number().int().min(0).optional(),
  wickets_taken: z.number().int().min(0).optional(),
  mvp_points: z.number().min(0).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updatePlayerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid player update." },
        { status: 400 }
      );
    }

    if (parsed.data.action === "REMOVE_FROM_TEAM") {
      const result = await removePlayerFromTeam(id, {
        refundPurse: parsed.data.refund_purse ?? true,
      });
      if (!result) {
        return NextResponse.json({ error: "Player not found." }, { status: 404 });
      }
      return NextResponse.json(result);
    }

    const { action: _action, refund_purse: _refund, ...patch } = parsed.data;
    void _action;
    void _refund;

    const player = await updatePlayer(id, patch);
    if (!player) {
      return NextResponse.json({ error: "Player not found." }, { status: 404 });
    }
    return NextResponse.json({ player });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update player." },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  const { id } = await context.params;
  const deleted = await deletePlayer(id);
  return NextResponse.json({ deleted });
}

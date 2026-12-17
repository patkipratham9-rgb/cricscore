import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { updateTournamentConfig } from "@/lib/store";

const configPatchSchema = z.object({
  tournament_name: z.string().min(3).max(160).optional(),
  season_label: z.string().min(2).max(80).optional(),
  sport_format: z.string().min(2).max(60).optional(),
  max_teams: z.number().int().min(2).max(32).optional(),
  overs_per_innings: z.number().int().min(1).max(50).optional(),
  default_purse_limit: z.number().int().min(0).optional(),
  points_per_win: z.number().int().min(1).max(10).optional(),
  points_per_tie: z.number().int().min(0).max(5).optional(),
  rules_text: z.string().max(4000).optional(),
  auction_live: z.boolean().optional(),
});

export async function PATCH(request: NextRequest) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = configPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid tournament configuration." },
        { status: 400 }
      );
    }

    const updated = await updateTournamentConfig(parsed.data);
    return NextResponse.json({ config: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update config." },
      { status: 400 }
    );
  }
}

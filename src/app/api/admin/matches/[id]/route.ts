import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import {
  deleteMatch,
  recalculateStandings,
  updateMatch,
} from "@/lib/store";

const updateMatchSchema = z.object({
  title: z.string().min(2).max(160).optional(),
  venue: z.string().min(2).max(160).optional(),
  scheduled_at: z.string().optional(),
  status: z
    .enum(["UPCOMING", "TOSS", "LIVE", "INNINGS_BREAK", "COMPLETED", "ABANDONED"])
    .optional(),
  overs_limit: z.number().int().min(1).max(50).optional(),
  controller_user_id: z.string().uuid().nullable().optional(),
  innings1_runs: z.number().int().min(0).optional(),
  innings1_wickets: z.number().int().min(0).max(10).optional(),
  innings1_balls: z.number().int().min(0).optional(),
  innings2_runs: z.number().int().min(0).optional(),
  innings2_wickets: z.number().int().min(0).max(10).optional(),
  innings2_balls: z.number().int().min(0).optional(),
  winner_team_id: z.string().uuid().nullable().optional(),
  result_summary: z.string().max(240).optional(),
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
    const parsed = updateMatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid match override." },
        { status: 400 }
      );
    }

    const updated = await updateMatch(id, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Match not found." }, { status: 404 });
    }

    // Recalculate standings whenever match outcome or scores are overridden
    if (
      parsed.data.status !== undefined ||
      parsed.data.winner_team_id !== undefined ||
      parsed.data.innings1_runs !== undefined ||
      parsed.data.innings2_runs !== undefined
    ) {
      await recalculateStandings();
    }

    return NextResponse.json({ match: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update match." },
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
  const ok = await deleteMatch(id);
  if (ok) await recalculateStandings();
  return NextResponse.json({ deleted: ok });
}

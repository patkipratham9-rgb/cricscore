import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { getMatchById, recordTossAndTransition } from "@/lib/store";

const tossSchema = z.object({
  tossWinnerTeamId: z.string().uuid(),
  tossDecision: z.enum(["BAT", "BOWL"]),
  targetStatus: z.enum(["TOSS", "LIVE"]).default("LIVE"),
  strikerId: z.string().uuid().nullable().optional(),
  nonStrikerId: z.string().uuid().nullable().optional(),
  bowlerId: z.string().uuid().nullable().optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const guard = await requireRole(["CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const { id } = await context.params;
    const match = await getMatchById(id);
    if (!match) {
      return NextResponse.json({ error: "Match not found." }, { status: 404 });
    }
    if (
      guard.session.role === "CONTROLLER" &&
      match.controller_user_id !== guard.session.sub
    ) {
      return NextResponse.json(
        { error: "Forbidden: you are not assigned to this match." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = tossSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid toss payload." },
        { status: 400 }
      );
    }

    const updated = await recordTossAndTransition({
      matchId: id,
      ...parsed.data,
    });
    return NextResponse.json({ match: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to record toss." },
      { status: 400 }
    );
  }
}

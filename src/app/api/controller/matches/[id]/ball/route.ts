import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isMatchDecided } from "@/lib/scoring";
import { requireRole } from "@/lib/security/auth-guard";
import {
  getMatchById,
  MatchDecidedError,
  recordBallDelivery,
  undoLastBallDelivery,
} from "@/lib/store";

const ballSchema = z.object({
  runsOffBat: z.number().int().min(0).max(7).default(0),
  extraType: z
    .enum(["NONE", "WIDE", "NO_BALL", "BYE", "LEG_BYE"])
    .default("NONE"),
  extraRuns: z.number().int().min(0).max(7).optional(),
  isWicket: z.boolean().default(false),
  wicketType: z
    .enum(["BOWLED", "CAUGHT", "LBW", "RUN_OUT", "STUMPED", "HIT_WICKET"])
    .nullable()
    .optional(),
  nextBatterId: z.string().uuid().nullable().optional(),
  commentary: z.string().max(300).optional(),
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

    if (isMatchDecided(match)) {
      return NextResponse.json(
        {
          error:
            "Scoring is locked because this match is already decided. Undo the last delivery or reopen the match before scoring again.",
          code: "MATCH_DECIDED",
        },
        { status: 409 }
      );
    }

    const body = await request.json();
    const parsed = ballSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid delivery payload." },
        { status: 400 }
      );
    }

    const result = await recordBallDelivery({
      matchId: id,
      ...parsed.data,
      actorUserId: guard.session.sub,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (
      err instanceof MatchDecidedError ||
      (err instanceof Error && err.message.includes("MATCH_DECIDED"))
    ) {
      return NextResponse.json(
        {
          error:
            "Scoring is locked because this match is already decided. Undo the last delivery or reopen the match before scoring again.",
          code: "MATCH_DECIDED",
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to score ball." },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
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

    const result = await undoLastBallDelivery(id);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to undo last ball." },
      { status: 400 }
    );
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isMatchDecided } from "@/lib/scoring";
import { requireRole } from "@/lib/security/auth-guard";
import {
  completeMatchAndSyncRecords,
  getMatchById,
  MatchDecidedError,
  reopenMatch,
  resumeSuspendedMatch,
  substituteInjuredPlayer,
  suspendMatchForTomorrow,
  switchToSecondInnings,
  updateMatch,
} from "@/lib/store";

const lifecycleSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("UPDATE_PLAYERS"),
    strikerId: z.string().uuid().nullable().optional(),
    nonStrikerId: z.string().uuid().nullable().optional(),
    bowlerId: z.string().uuid().nullable().optional(),
  }),
  z.object({
    action: z.literal("SWAP_STRIKE"),
  }),
  z.object({
    action: z.literal("SWITCH_INNINGS"),
  }),
  z.object({
    action: z.literal("REOPEN_MATCH"),
    superOver: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("SUBSTITUTE_PLAYER"),
    teamId: z.string().uuid(),
    outPlayerId: z.string().uuid(),
    inPlayerId: z.string().uuid(),
    reason: z.string().trim().min(2).max(120).optional(),
  }),
  z.object({
    action: z.literal("SUSPEND_MATCH"),
    resumeAt: z.string().max(64).nullable().optional(),
  }),
  z.object({
    action: z.literal("RESUME_MATCH"),
  }),
  z.object({
    action: z.literal("COMPLETE_MATCH"),
    winnerTeamId: z.string().uuid().nullable().optional(),
    resultSummary: z.string().max(240).optional(),
    playerOfMatchId: z.string().uuid().nullable().optional(),
  }),
]);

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
    const parsed = lifecycleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid lifecycle action." },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (data.action === "REOPEN_MATCH") {
      const updated = await reopenMatch(id, {
        superOver: Boolean(data.superOver),
      });
      return NextResponse.json({ match: updated });
    }
    if (data.action === "SUBSTITUTE_PLAYER") {
      const result = await substituteInjuredPlayer({
        matchId: id,
        teamId: data.teamId,
        outPlayerId: data.outPlayerId,
        inPlayerId: data.inPlayerId,
        reason: data.reason,
        actorUserId: guard.session.sub,
      });
      return NextResponse.json(result);
    }
    if (data.action === "SUSPEND_MATCH") {
      const updated = await suspendMatchForTomorrow({
        matchId: id,
        resumeAt: data.resumeAt,
      });
      return NextResponse.json({ match: updated });
    }
    if (data.action === "RESUME_MATCH") {
      const updated = await resumeSuspendedMatch(id);
      return NextResponse.json({ match: updated });
    }
    if (data.action === "SWAP_STRIKE") {
      if (isMatchDecided(match)) {
        return NextResponse.json(
          {
            error:
              "Match is already decided. Undo the last delivery or reopen the match first.",
            code: "MATCH_DECIDED",
          },
          { status: 409 }
        );
      }
      const updated = await updateMatch(id, {
        striker_player_id: match.non_striker_player_id,
        non_striker_player_id: match.striker_player_id,
      });
      return NextResponse.json({ match: updated });
    }
    if (data.action === "UPDATE_PLAYERS") {
      const updated = await updateMatch(id, {
        striker_player_id:
          data.strikerId !== undefined ? data.strikerId : match.striker_player_id,
        non_striker_player_id:
          data.nonStrikerId !== undefined
            ? data.nonStrikerId
            : match.non_striker_player_id,
        current_bowler_id:
          data.bowlerId !== undefined ? data.bowlerId : match.current_bowler_id,
      });
      return NextResponse.json({ match: updated });
    }
    if (data.action === "SWITCH_INNINGS") {
      const updated = await switchToSecondInnings(id);
      return NextResponse.json({ match: updated });
    }

    const completed = await completeMatchAndSyncRecords({
      matchId: id,
      winnerTeamId: data.winnerTeamId,
      resultSummary: data.resultSummary,
      playerOfMatchId: data.playerOfMatchId,
    });
    return NextResponse.json({ match: completed });
  } catch (err) {
    if (err instanceof MatchDecidedError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Lifecycle action failed." },
      { status: 400 }
    );
  }
}

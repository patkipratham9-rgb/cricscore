import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  canManageTeamJerseys,
  detectDuplicateJerseys,
  normalizeJerseyNumber,
} from "@/lib/jersey";
import { requireRole } from "@/lib/security/auth-guard";
import {
  getPlayerById,
  listPlayers,
  resolveDuplicateJerseyNumber,
} from "@/lib/store";

const resolveJerseySchema = z.object({
  playerId: z.string().uuid("Valid player ID is required."),
  newNumber: z.union([z.number(), z.string()]),
  reason: z.string().trim().max(240).optional(),
});

export async function POST(request: NextRequest) {
  const guard = await requireRole(["TEAM", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = resolveJerseySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid jersey resolution payload." },
        { status: 400 }
      );
    }

    const normalizedNew = normalizeJerseyNumber(parsed.data.newNumber);
    if (normalizedNew === null) {
      return NextResponse.json(
        { error: "Jersey number must be a whole number between 0 and 999." },
        { status: 400 }
      );
    }

    const player = await getPlayerById(parsed.data.playerId);
    if (!player) {
      return NextResponse.json({ error: "Player not found." }, { status: 404 });
    }
    if (!player.team_id) {
      return NextResponse.json(
        { error: "Player is not currently assigned to a team squad." },
        { status: 400 }
      );
    }

    // Strict Team-Head / Team-Principal ownership check (with ADMIN fallback)
    if (!canManageTeamJerseys(guard.session, player.team_id)) {
      return NextResponse.json(
        {
          error:
            "Forbidden: only the authenticated team head for this team (or an Admin) may resolve jersey conflicts.",
        },
        { status: 403 }
      );
    }

    const squad = await listPlayers(player.team_id);
    const report = detectDuplicateJerseys(squad, player.team_id);

    if (!report.conflictingPlayerIds.has(player.id)) {
      return NextResponse.json(
        {
          error:
            "No duplicate jersey conflict exists for this player. Reassignment is restricted to active jersey collisions.",
          code: "NO_DUPLICATE_CONFLICT",
        },
        { status: 409 }
      );
    }

    const oldNumber = normalizeJerseyNumber(player.jersey_number);
    if (oldNumber === normalizedNew) {
      return NextResponse.json(
        { error: "Choose a different jersey number to resolve the conflict." },
        { status: 400 }
      );
    }

    const conflictingOwner = squad.find(
      (p) =>
        p.id !== player.id &&
        normalizeJerseyNumber(p.jersey_number) === normalizedNew
    );
    if (conflictingOwner) {
      return NextResponse.json(
        {
          error: `Jersey #${normalizedNew} is already assigned to ${conflictingOwner.name} on this team.`,
          code: "JERSEY_ALREADY_TAKEN",
        },
        { status: 409 }
      );
    }

    const result = await resolveDuplicateJerseyNumber({
      teamId: player.team_id,
      playerId: player.id,
      oldNumber,
      newNumber: normalizedNew,
      changedBy: guard.session.sub,
      reason:
        parsed.data.reason?.trim() ||
        `Resolved duplicate jersey #${oldNumber ?? "--"} collision`,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to update jersey number.";
    const status = msg.toLowerCase().includes("duplicate") || msg.toLowerCase().includes("already")
      ? 409
      : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { normalizeJerseyNumber } from "@/lib/jersey";
import { requireRole } from "@/lib/security/auth-guard";
import { getPlayerById, listPlayers, updatePlayer } from "@/lib/store";

const patchPlayerSchema = z.object({
  playerId: z.string().uuid(),
  role: z.enum(["BATTER", "BOWLER", "ALL_ROUNDER", "WICKET_KEEPER"]).optional(),
  jersey_number: z.number().int().min(0).max(999).nullable().optional(),
  batting_style: z.string().max(64).optional(),
  bowling_style: z.string().max(64).optional(),
  is_captain: z.boolean().optional(),
  is_playing_xi: z.boolean().optional(),
});

export async function POST() {
  const guard = await requireRole(["TEAM", "ADMIN"]);
  if ("error" in guard) return guard.error;

  return NextResponse.json(
    {
      error:
        "Teams cannot add players directly. Players can only join a team through the official Live Auction.",
    },
    { status: 403 }
  );
}

export async function PATCH(request: NextRequest) {
  const guard = await requireRole(["TEAM", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = patchPlayerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid player update." },
        { status: 400 }
      );
    }

    const existing = await getPlayerById(parsed.data.playerId);
    if (!existing) {
      return NextResponse.json({ error: "Player not found." }, { status: 404 });
    }

    if (guard.session.role === "TEAM" && existing.team_id !== guard.session.teamId) {
      return NextResponse.json(
        { error: "Forbidden: you can only edit players on your own team." },
        { status: 403 }
      );
    }

    // Enforce squad-level jersey uniqueness if jersey_number is modified
    if (
      parsed.data.jersey_number !== undefined &&
      parsed.data.jersey_number !== null &&
      existing.team_id
    ) {
      const normalized = normalizeJerseyNumber(parsed.data.jersey_number);
      const squad = await listPlayers(existing.team_id);
      const conflict = squad.find(
        (p) =>
          p.id !== existing.id &&
          normalizeJerseyNumber(p.jersey_number) === normalized
      );
      if (conflict) {
        return NextResponse.json(
          {
            error: `Jersey #${normalized} is already assigned to ${conflict.name} on this team.`,
            code: "JERSEY_ALREADY_TAKEN",
          },
          { status: 409 }
        );
      }
    }

    const { playerId, ...patch } = parsed.data;
    const updated = await updatePlayer(playerId, patch);
    return NextResponse.json({ player: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update player." },
      { status: 400 }
    );
  }
}

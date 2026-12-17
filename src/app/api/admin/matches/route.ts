import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { createMatch, listMatches } from "@/lib/store";

const createMatchSchema = z.object({
  title: z.string().min(3).max(160),
  venue: z.string().min(2).max(160),
  scheduled_at: z.string().min(8),
  overs_limit: z.number().int().min(1).max(50).optional(),
  team_a_id: z.string().uuid(),
  team_b_id: z.string().uuid(),
  controller_user_id: z.string().uuid().nullable().optional(),
});

export async function GET() {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;
  const matches = await listMatches();
  return NextResponse.json({ matches });
}

export async function POST(request: NextRequest) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = createMatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid match details." },
        { status: 400 }
      );
    }
    const match = await createMatch(parsed.data);
    return NextResponse.json({ match }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create match." },
      { status: 400 }
    );
  }
}

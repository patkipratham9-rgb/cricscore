import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import {
  getNotificationPreferences,
  upsertNotificationPreferences,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const preferencesPatchSchema = z.object({
  schedule_enabled: z.boolean().optional(),
  moments_enabled: z.boolean().optional(),
  auction_enabled: z.boolean().optional(),
  followed_team_ids: z.array(z.string().min(1).max(64)).max(32).optional(),
  player_reference_alerts: z.boolean().optional(),
});

export async function GET() {
  const guard = await requireRole(["USER", "TEAM", "CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const preferences = await getNotificationPreferences(guard.session.sub);
    return NextResponse.json({ preferences });
  } catch {
    return NextResponse.json(
      { error: "Unable to load notification preferences." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const guard = await requireRole(["USER", "TEAM", "CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = preferencesPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid notification preferences." },
        { status: 400 }
      );
    }

    const preferences = await upsertNotificationPreferences(
      guard.session.sub,
      parsed.data
    );

    return NextResponse.json({
      ok: true,
      preferences,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to save notification preferences." },
      { status: 500 }
    );
  }
}

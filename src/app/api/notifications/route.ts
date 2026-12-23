import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import {
  ensureUpcomingMatchRemindersForUser,
  getNotificationPreferences,
  listTeams,
  listUserNotifications,
  markUserNotificationsRead,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const markReadSchema = z
  .object({
    ids: z.array(z.string().min(1)).max(100).optional(),
    markAll: z.boolean().optional(),
  })
  .refine((val) => val.markAll || (val.ids && val.ids.length > 0), {
    message: "Provide notification IDs or set markAll to true.",
  });

export async function GET(request: NextRequest) {
  const guard = await requireRole(["USER", "TEAM", "CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const rawLimit = Number(request.nextUrl.searchParams.get("limit") || "40");
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(1, Math.floor(rawLimit)), 100)
      : 40;

    // Lazily generate idempotent 60-minute upcoming match reminders
    await ensureUpcomingMatchRemindersForUser(guard.session.sub).catch(() => {});

    const [{ notifications, unreadCount }, preferences, teams] =
      await Promise.all([
        listUserNotifications(guard.session.sub, limit),
        getNotificationPreferences(guard.session.sub),
        listTeams(),
      ]);

    const safeTeams = teams.map((t) => ({
      id: t.id,
      name: t.name,
      short_code: t.short_code,
      primary_color: t.primary_color,
    }));

    return NextResponse.json({
      notifications,
      unreadCount,
      preferences,
      teams: safeTeams,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to load notifications." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const guard = await requireRole(["USER", "TEAM", "CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = markReadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid read-state payload." },
        { status: 400 }
      );
    }

    const result = await markUserNotificationsRead(guard.session.sub, {
      ids: parsed.data.ids,
      markAll: parsed.data.markAll,
    });

    return NextResponse.json({
      ok: true,
      updated: result.updated,
    });
  } catch {
    return NextResponse.json(
      { error: "Unable to update notification status." },
      { status: 500 }
    );
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import {
  clearWhatsAppAlertLogs,
  getWhatsAppConfig,
  listWhatsAppAlertLogs,
  sendBreakWhatsAppAlert,
  sendMatchWhatsAppAlert,
  sendTestWhatsAppAlert,
  updateWhatsAppConfig,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const configPatchSchema = z.object({
  enabled: z.boolean().optional(),
  community_name: z.string().max(120).optional(),
  public_live_url: z.string().max(300).optional(),
  notify_next_match: z.boolean().optional(),
  notify_toss_result: z.boolean().optional(),
  notify_match_completed: z.boolean().optional(),
  include_next_match_after_result: z.boolean().optional(),
});

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("TEST") }),
  z.object({
    action: z.literal("SEND_MATCH_ALERT"),
    matchId: z.string().uuid(),
    eventType: z.enum(["NEXT_MATCH", "TOSS_RESULT", "MATCH_COMPLETED"]),
  }),
  z.object({
    action: z.literal("SEND_BREAK_ALERT"),
    breakType: z.enum(["BREAK", "TEA_BREAK", "LUNCH_BREAK"]),
    resumeNote: z.string().max(140).optional(),
  }),
  z.object({ action: z.literal("CLEAR_LOGS") }),
]);

export async function GET() {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  const [config, logs] = await Promise.all([
    getWhatsAppConfig(),
    listWhatsAppAlertLogs(50),
  ]);

  return NextResponse.json(
    { config, logs },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PATCH(request: NextRequest) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = configPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid WhatsApp settings." },
        { status: 400 }
      );
    }

    const { public_live_url, ...rest } = parsed.data;
    if (
      public_live_url &&
      public_live_url.trim().length > 0 &&
      !/^https?:\/\//i.test(public_live_url.trim())
    ) {
      return NextResponse.json(
        { error: "Public Live Link URL must start with http:// or https://." },
        { status: 400 }
      );
    }

    const updated = await updateWhatsAppConfig({
      ...rest,
      ...(public_live_url !== undefined
        ? { public_live_url: public_live_url.trim() }
        : {}),
    });
    return NextResponse.json({ config: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save settings." },
      { status: 400 }
    );
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid alert action." },
        { status: 400 }
      );
    }

    if (parsed.data.action === "CLEAR_LOGS") {
      await clearWhatsAppAlertLogs();
      return NextResponse.json({ cleared: true, logs: [] });
    }

    const log =
      parsed.data.action === "TEST"
        ? await sendTestWhatsAppAlert()
        : parsed.data.action === "SEND_BREAK_ALERT"
          ? await sendBreakWhatsAppAlert(
              parsed.data.breakType,
              parsed.data.resumeNote
            )
          : await sendMatchWhatsAppAlert(
              parsed.data.matchId,
              parsed.data.eventType
            );

    const logs = await listWhatsAppAlertLogs(50);
    return NextResponse.json({ log, logs }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Alert generation failed." },
      { status: 400 }
    );
  }
}

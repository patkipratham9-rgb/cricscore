import { NextResponse } from "next/server";
import { requireRole } from "@/lib/security/auth-guard";
import {
  getDashboardSnapshot,
  getWhatsAppConfig,
  listContactMessages,
  listPlayers,
  listUsers,
  listWhatsAppAlertLogs,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  const [
    snapshot,
    allPlayers,
    users,
    contactMessages,
    whatsappConfig,
    whatsappLogs,
  ] = await Promise.all([
    getDashboardSnapshot(),
    listPlayers(),
    listUsers(),
    listContactMessages(),
    getWhatsAppConfig(),
    listWhatsAppAlertLogs(50),
  ]);

  return NextResponse.json(
    {
      ...snapshot,
      players: allPlayers,
      users,
      controllers: users.filter((u) => u.role === "CONTROLLER"),
      teamAccounts: users.filter((u) => u.role === "TEAM"),
      contactMessages,
      whatsappConfig,
      whatsappLogs,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminClient } from "@/components/AdminClient";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
import {
  getDashboardSnapshot,
  getWhatsAppConfig,
  listContactMessages,
  listPlayers,
  listUsers,
  listWhatsAppAlertLogs,
} from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Hardened Admin Command Panel",
  description:
    "2FA-protected tournament administration for team provisioning, controller credentials, schedule configuration, live auction gavel, and result overrides.",
  alternates: {
    canonical: buildCanonicalUrl("/admin"),
  },
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  const session = await getServerSession();
  if (!session || session.role !== "ADMIN" || !session.twoFactorVerified) {
    redirect("/login?next=/admin&reason=admin_2fa_required");
  }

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

  return (
    <AdminClient
      session={session}
      initialData={{
        ...snapshot,
        players: allPlayers,
        users,
        controllers: users.filter((u) => u.role === "CONTROLLER"),
        teamAccounts: users.filter((u) => u.role === "TEAM"),
        contactMessages,
        whatsappConfig,
        whatsappLogs,
      }}
    />
  );
}

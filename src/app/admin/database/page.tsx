import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AdminDatabaseClient } from "@/components/AdminDatabaseClient";
import { inspectDatabaseState } from "@/lib/database-inspector.server";
import { getServerSession } from "@/lib/security/auth-guard";
import { buildCanonicalUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Database Status & Read-Only Inspector",
  description:
    "Admin-only Supabase PostgreSQL health status, player-photos storage bucket check, live table counts, and read-only record preview.",
  alternates: {
    canonical: buildCanonicalUrl("/admin/database"),
  },
  robots: { index: false, follow: false },
};

export default async function AdminDatabasePage() {
  const session = await getServerSession();
  if (!session || session.role !== "ADMIN" || !session.twoFactorVerified) {
    redirect("/login?next=/admin/database&reason=admin_2fa_required");
  }

  const initialData = await inspectDatabaseState({ table: "users", limit: "all" });

  return <AdminDatabaseClient session={session} initialData={initialData} />;
}

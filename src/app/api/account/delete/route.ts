import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import { clearAuthCookies, shouldUseSecureCookie } from "@/lib/security/jwt";
import { deleteUser, listUsers } from "@/lib/store";
import {
  createClient as createSupabaseServerClient,
  getSupabaseServerClient,
} from "@/lib/supabase/server";

const deleteAccountSchema = z.object({
  reason: z.enum([
    "privacy_concerns",
    "not_using_platform",
    "missing_features",
    "switching_accounts",
    "other",
  ]),
  notes: z.string().trim().max(500).optional().default(""),
  confirmation: z.literal("DELETE", {
    errorMap: () => ({ message: 'Type "DELETE" to confirm account deletion.' }),
  }),
});

export async function POST(request: NextRequest) {
  // 1. Server-side verification via supabase.auth.getUser() (via requireRole)
  const guard = await requireRole(["USER", "TEAM", "CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  const { session } = guard;

  try {
    const body = await request.json();
    const parsed = deleteAccountSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid deletion request." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Prevent locking out the platform by deleting the last active ADMIN account
    if (session.role === "ADMIN") {
      const allUsers = await listUsers();
      const activeAdmins = allUsers.filter(
        (u) => u.role === "ADMIN" && u.is_active && u.id !== session.sub
      );
      if (activeAdmins.length === 0) {
        return NextResponse.json(
          {
            error:
              "Cannot delete the only active administrator account. Create another Admin first.",
          },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    const { reason, notes } = parsed.data;
    const sbAdmin = getSupabaseServerClient();

    // 2. Save anonymized exit reason (strictly ZERO PII: reason, notes, role, deleted_at)
    if (sbAdmin) {
      await sbAdmin.from("account_deletion_logs").insert({
        reason,
        notes: notes.slice(0, 500),
        role: session.role,
        deleted_at: new Date().toISOString(),
      });

      // Nullify controller FK references cleanly before removing user record
      await sbAdmin
        .from("matches")
        .update({ controller_user_id: null })
        .eq("controller_user_id", session.sub);
    }

    // 3. Delete user's application record (Supabase or local fallback store)
    await deleteUser(session.sub);

    // 4. Delete Supabase Auth user via server-side service role admin client
    if (sbAdmin) {
      try {
        await sbAdmin.auth.admin.deleteUser(session.sub);
      } catch {
        // Ignore if account only existed in custom users table and not Supabase Auth
      }
    }

    // 5. Sign out SSR session & clear all authentication cookies
    try {
      const sbAuth = await createSupabaseServerClient();
      if (sbAuth) {
        await sbAuth.auth.signOut();
      }
    } catch {
      // Proceed to clear cookies directly
    }

    const response = NextResponse.json(
      {
        ok: true,
        redirectTo: "/login?reason=account_deleted",
        message: "Your account and associated personal data have been deleted.",
      },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );

    clearAuthCookies(response, request.url);

    const secure = shouldUseSecureCookie(request.url);
    for (const cookie of request.cookies.getAll()) {
      if (cookie.name.startsWith("sb-")) {
        response.cookies.set(cookie.name, "", {
          httpOnly: true,
          secure,
          sameSite: "strict",
          path: "/",
          maxAge: 0,
        });
      }
    }

    return response;
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to delete account.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

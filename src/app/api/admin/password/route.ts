import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import {
  clearAuthCookies,
  revokeUserSessions,
  shouldUseSecureCookie,
} from "@/lib/security/jwt";
import {
  hashPassword,
  validatePasswordStrength,
  verifyPassword,
} from "@/lib/security/password";
import { getClientIp } from "@/lib/security/rate-limit";
import { verifyTotpToken } from "@/lib/security/totp";
import {
  checkIpRateLimit,
  clearIpRateLimit,
  findUserById,
  recordIpFailure,
  recordSecurityAuditEvent,
  updateUser,
} from "@/lib/store";
import { createClient as createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required.").max(128),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters.")
    .max(128),
  confirmPassword: z.string().min(8, "Please confirm your new password.").max(128),
  totpCode: z
    .string()
    .regex(/^\d{6}$/, "Enter a valid 6-digit 2-Step Verification (TOTP) code."),
});

export async function POST(request: NextRequest) {
  // 1. Strict non-refreshing Admin verification (supabase.auth.getUser() + app_metadata.role)
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  const { session } = guard;
  const ip = getClientIp(request);
  const rateKey = `${session.sub}:${ip}`;

  const rate = await checkIpRateLimit(rateKey, "admin-password");
  if (rate.blocked) {
    return NextResponse.json(
      {
        error: `Too many password change attempts. Try again in ${Math.ceil(
          rate.retryAfterSeconds / 60
        )} minute(s).`,
      },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const body = await request.json();
    const parsed = changePasswordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid password input." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const { currentPassword, newPassword, confirmPassword, totpCode } = parsed.data;
    if (newPassword !== confirmPassword) {
      return NextResponse.json(
        { error: "New password and confirmation do not match." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      return NextResponse.json(
        { error: strengthError },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (newPassword === currentPassword) {
      return NextResponse.json(
        { error: "New password must be different from your current password." },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const user = await findUserById(session.sub);
    const supabase = await createSupabaseServerClient();

    // Check if caller has an active Supabase Auth user
    let supabaseUserEmail: string | null = null;
    if (supabase) {
      const { data: sbUserData } = await supabase.auth.getUser();
      if (sbUserData?.user && sbUserData.user.id === session.sub) {
        supabaseUserEmail = sbUserData.user.email ?? null;
      }
    }

    if (!user && !supabaseUserEmail) {
      return NextResponse.json(
        { error: "Administrator account not found." },
        { status: 404, headers: { "Cache-Control": "no-store" } }
      );
    }

    // 2. Verify current (last) password server-side
    if (user) {
      if (user.role !== "ADMIN" || !user.is_active) {
        return NextResponse.json(
          { error: "Administrator account not found." },
          { status: 404, headers: { "Cache-Control": "no-store" } }
        );
      }
      const matchesCurrent = await verifyPassword(currentPassword, user.password_hash);
      if (!matchesCurrent) {
        await recordIpFailure(rateKey, "admin-password");
        await recordSecurityAuditEvent({
          event_type: "ADMIN_PASSWORD_CHANGE_FAILED",
          actor_user_id: user.id,
          actor_role: user.role,
          target_type: "user",
          target_id: user.id,
          client_ip: ip,
          metadata: { reason: "invalid_current_password" },
        });
        return NextResponse.json(
          { error: "Current password is incorrect." },
          { status: 401, headers: { "Cache-Control": "no-store" } }
        );
      }
    } else if (supabase && supabaseUserEmail) {
      const { error: reauthErr } = await supabase.auth.signInWithPassword({
        email: supabaseUserEmail,
        password: currentPassword,
      });
      if (reauthErr) {
        await recordIpFailure(rateKey, "admin-password");
        return NextResponse.json(
          { error: "Current password is incorrect." },
          { status: 401, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    // 3. Verify 2-Step Verification (TOTP / Supabase MFA challenge) server-side
    let mfaVerified = false;
    if (user?.totp_secret) {
      mfaVerified = verifyTotpToken(user.totp_secret, totpCode, 1);
    }

    if (!mfaVerified && supabase && supabaseUserEmail) {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      const verifiedTotp = factors?.totp?.find((f) => f.status === "verified");
      if (verifiedTotp) {
        const { error: mfaErr } = await supabase.auth.mfa.challengeAndVerify({
          factorId: verifiedTotp.id,
          code: totpCode,
        });
        mfaVerified = !mfaErr;
      }
    }

    if (!mfaVerified) {
      await recordIpFailure(rateKey, "admin-password");
      if (user) {
        await recordSecurityAuditEvent({
          event_type: "ADMIN_PASSWORD_CHANGE_FAILED",
          actor_user_id: user.id,
          actor_role: user.role,
          target_type: "user",
          target_id: user.id,
          client_ip: ip,
          metadata: { reason: "invalid_2fa_code" },
        });
      }
      return NextResponse.json(
        { error: "Invalid 6-digit 2-Step Verification code." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    // 4. Persist new password hash (and sync Supabase Auth password if active)
    if (user) {
      const newHash = await hashPassword(newPassword);
      await updateUser(user.id, {
        password_hash: newHash,
        failed_login_attempts: 0,
        locked_until: null,
      });
    }

    if (supabase && supabaseUserEmail) {
      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateErr) {
        return NextResponse.json(
          { error: updateErr.message || "Failed to update Supabase Auth password." },
          { status: 400, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    await clearIpRateLimit(rateKey, "admin-password");

    if (user) {
      await recordSecurityAuditEvent({
        event_type: "ADMIN_PASSWORD_CHANGED",
        actor_user_id: user.id,
        actor_role: user.role,
        target_type: "user",
        target_id: user.id,
        client_ip: ip,
        metadata: { mfa_verified: true, sessions_invalidated: true },
      });
    }

    // 5. Invalidate ALL existing admin sessions and force clean re-authentication
    revokeUserSessions(session.sub);
    if (supabase) {
      try {
        await supabase.auth.signOut({ scope: "global" });
      } catch {
        // Proceed to clear local session cookies directly
      }
    }

    const response = NextResponse.json(
      {
        ok: true,
        requiresRelogin: true,
        redirectTo: "/login?next=/admin&reason=password_changed",
        message:
          "Admin password updated and existing sessions invalidated. Please sign in again with your new password.",
      },
      { status: 200, headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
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
          err instanceof Error ? err.message : "Failed to update admin password.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

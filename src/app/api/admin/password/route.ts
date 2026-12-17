import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import {
  hashPassword,
  validatePasswordStrength,
  verifyPassword,
} from "@/lib/security/password";
import { getClientIp } from "@/lib/security/rate-limit";
import {
  checkIpRateLimit,
  clearIpRateLimit,
  findUserById,
  recordIpFailure,
  recordSecurityAuditEvent,
  updateUser,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required.").max(128),
  newPassword: z.string().min(8, "New password must be at least 8 characters.").max(128),
  confirmPassword: z.string().min(8, "Please confirm your new password.").max(128),
});

export async function POST(request: NextRequest) {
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

    const { currentPassword, newPassword, confirmPassword } = parsed.data;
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
    if (!user || user.role !== "ADMIN" || !user.is_active) {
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

    const newHash = await hashPassword(newPassword);
    await updateUser(user.id, {
      password_hash: newHash,
      failed_login_attempts: 0,
      locked_until: null,
    });
    await clearIpRateLimit(rateKey, "admin-password");

    await recordSecurityAuditEvent({
      event_type: "ADMIN_PASSWORD_CHANGED",
      actor_user_id: user.id,
      actor_role: user.role,
      target_type: "user",
      target_id: user.id,
      client_ip: ip,
    });

    return NextResponse.json(
      {
        ok: true,
        message: "Admin password updated successfully. Use your new password on next sign-in.",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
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

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  attachSessionCapCookie,
  attachSessionCookie,
  clearGuestFirstSeenCookie,
  createSessionCapBounds,
  PENDING_2FA_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  shouldUseSecureCookie,
  signSessionCapToken,
  signSessionToken,
  verifyPending2FAToken,
} from "@/lib/security/jwt";
import {
  formatRemainingDuration,
  getClientIp,
  getLockoutRemainingSeconds,
  MAX_FAILED_LOGIN_ATTEMPTS,
} from "@/lib/security/rate-limit";
import { verifyTotpToken } from "@/lib/security/totp";
import { validateHoneypot } from "@/lib/security/turnstile";
import {
  clearIpRateLimit,
  findUserById,
  recordFailedAccountLogin,
  recordIpFailure,
  resetAccountLoginState,
  sanitizeUser,
  updateUser,
} from "@/lib/store";

const verifySchema = z.object({
  code: z.string().regex(/^\d{6}$/, "Enter a valid 6-digit TOTP code."),
  website: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  try {
    const pendingCookie = request.cookies.get(PENDING_2FA_COOKIE_NAME)?.value;
    if (!pendingCookie) {
      return NextResponse.json(
        { error: "2FA session expired. Please sign in with your password again." },
        { status: 401 }
      );
    }

    const pending = await verifyPending2FAToken(pendingCookie);
    if (!pending) {
      return NextResponse.json(
        { error: "Invalid or expired 2FA challenge token." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid 2FA code format." },
        { status: 400 }
      );
    }

    const hp = validateHoneypot({ website: parsed.data.website });
    if (!hp.passed) {
      await recordIpFailure(ip, "2fa");
      return NextResponse.json({ error: "Automated request rejected." }, { status: 403 });
    }

    const user = await findUserById(pending.userId);
    if (!user || user.role !== "ADMIN" || !user.totp_secret) {
      return NextResponse.json(
        { error: "Admin 2FA configuration not found." },
        { status: 403 }
      );
    }

    const lockoutRemaining = getLockoutRemainingSeconds(user.locked_until);
    if (lockoutRemaining > 0) {
      return NextResponse.json(
        {
          error: `Admin account locked for ${formatRemainingDuration(lockoutRemaining)}.`,
          locked: true,
        },
        { status: 429 }
      );
    }

    const validTotp = verifyTotpToken(user.totp_secret, parsed.data.code, 1);
    if (!validTotp) {
      await recordIpFailure(ip, "2fa");
      const { attempts, lockedUntil } = await recordFailedAccountLogin(user);
      if (lockedUntil) {
        return NextResponse.json(
          {
            error:
              "Too many invalid 2FA attempts. Admin account locked for 15 minutes.",
            locked: true,
          },
          { status: 429 }
        );
      }
      return NextResponse.json(
        {
          error: `Invalid 6-digit TOTP code (${Math.max(
            0,
            MAX_FAILED_LOGIN_ATTEMPTS - attempts
          )} attempts left).`,
        },
        { status: 401 }
      );
    }

    // Mark TOTP enabled + clear lockout + issue verified ADMIN JWT cookie
    await Promise.all([
      updateUser(user.id, { totp_enabled: true }),
      resetAccountLoginState(user.id, ip),
      clearIpRateLimit(ip, "login"),
      clearIpRateLimit(ip, "2fa"),
    ]);

    const capBounds = createSessionCapBounds("ADMIN");
    const [sessionToken, capToken] = await Promise.all([
      signSessionToken({
        sub: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        displayName: user.display_name,
        teamId: user.team_id,
        twoFactorVerified: true,
        sessionStartedAt: capBounds.sessionStartedAt,
        sessionExpiresAt: capBounds.sessionExpiresAt,
      }),
      signSessionCapToken({
        sub: user.id,
        role: "ADMIN",
        sessionStartedAt: capBounds.sessionStartedAt,
        sessionExpiresAt: capBounds.sessionExpiresAt,
      }),
    ]);

    const response = NextResponse.json({
      verified: true,
      user: sanitizeUser({ ...user, totp_enabled: true }),
      redirectTo: "/admin",
    });

    // Strict access-token-only session for ADMIN (shorter TTL takes precedence over 48h cap)
    attachSessionCookie(response, sessionToken, request.url, "ADMIN");
    attachSessionCapCookie(response, capToken, capBounds.ttlSeconds, request.url);
    clearGuestFirstSeenCookie(response, request.url);
    response.cookies.set(REFRESH_COOKIE_NAME, "", {
      httpOnly: true,
      secure: shouldUseSecureCookie(request.url),
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    response.cookies.set(PENDING_2FA_COOKIE_NAME, "", {
      httpOnly: true,
      secure: shouldUseSecureCookie(request.url),
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });

    return response;
  } catch (err) {
    console.error("2FA verify error:", err);
    return NextResponse.json(
      { error: "Internal 2FA verification error." },
      { status: 500 }
    );
  }
}

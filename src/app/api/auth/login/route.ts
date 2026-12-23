import { NextResponse, type NextRequest } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import {
  attachPending2FACookie,
  attachRefreshCookie,
  attachSessionCapCookie,
  attachSessionCookie,
  clearGuestFirstSeenCookie,
  createSessionCapBounds,
  signPending2FAToken,
  signRefreshToken,
  signSessionCapToken,
  signSessionToken,
} from "@/lib/security/jwt";
import { verifyPassword } from "@/lib/security/password";
import {
  formatRemainingDuration,
  getClientIp,
  getLockoutRemainingSeconds,
  MAX_FAILED_LOGIN_ATTEMPTS,
} from "@/lib/security/rate-limit";
import { buildOtpAuthUri, generateTotpSecret } from "@/lib/security/totp";
import { validateHoneypot, verifyTurnstileToken } from "@/lib/security/turnstile";
import {
  checkIpRateLimit,
  clearIpRateLimit,
  findUserByIdentifier,
  recordFailedAccountLogin,
  recordIpFailure,
  resetAccountLoginState,
  sanitizeUser,
  updateUser,
} from "@/lib/store";

const loginSchema = z.object({
  identifier: z.string().min(2, "Username or email is required").max(160),
  password: z.string().min(1, "Password is required").max(128),
  turnstileToken: z.string().optional(),
  // Honeypot anti-bot trap fields (must remain blank)
  website: z.string().optional(),
  company_fax: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid login payload." },
        { status: 400 }
      );
    }

    const { identifier, password, turnstileToken, website, company_fax } = parsed.data;

    // 1. Honeypot trap validation
    const hp = validateHoneypot({ website, company_fax });
    if (!hp.passed) {
      await recordIpFailure(ip, "login");
      return NextResponse.json(
        { error: "Automated bot submission rejected." },
        { status: 403 }
      );
    }

    // 2. IP-level rate limit check
    const ipLimit = await checkIpRateLimit(ip, "login");
    if (ipLimit.blocked) {
      return NextResponse.json(
        {
          error: `Too many failed attempts from this IP. Try again in ${formatRemainingDuration(
            ipLimit.retryAfterSeconds
          )}.`,
          retryAfterSeconds: ipLimit.retryAfterSeconds,
        },
        { status: 429 }
      );
    }

    // 3. Cloudflare Turnstile human verification
    const botCheck = await verifyTurnstileToken(turnstileToken, ip);
    if (!botCheck.passed) {
      return NextResponse.json(
        { error: botCheck.reason || "Human verification failed." },
        { status: 403 }
      );
    }

    // 4. Lookup account
    const user = await findUserByIdentifier(identifier);
    if (!user || !user.is_active) {
      await recordIpFailure(ip, "login");
      return NextResponse.json(
        { error: "Invalid username/email or password." },
        { status: 401 }
      );
    }

    // 5. Account-level 15-minute lockout check
    const lockoutRemaining = getLockoutRemainingSeconds(user.locked_until);
    if (lockoutRemaining > 0) {
      return NextResponse.json(
        {
          error: `Account locked due to ${MAX_FAILED_LOGIN_ATTEMPTS} failed attempts. Unlock in ${formatRemainingDuration(
            lockoutRemaining
          )}.`,
          locked: true,
          retryAfterSeconds: lockoutRemaining,
        },
        { status: 429 }
      );
    }

    // 6. Strict bcryptjs password comparison
    const passwordMatches = await verifyPassword(password, user.password_hash);
    if (!passwordMatches) {
      await recordIpFailure(ip, "login");
      const { attempts, lockedUntil } = await recordFailedAccountLogin(user);
      const remainingAttempts = Math.max(0, MAX_FAILED_LOGIN_ATTEMPTS - attempts);

      if (lockedUntil) {
        return NextResponse.json(
          {
            error:
              "Maximum failed login attempts (5) reached. Account locked for 15 minutes.",
            locked: true,
            retryAfterSeconds: 15 * 60,
          },
          { status: 429 }
        );
      }

      return NextResponse.json(
        {
          error: `Invalid credentials. ${remainingAttempts} attempt${
            remainingAttempts === 1 ? "" : "s"
          } remaining before 15-minute lockout.`,
          remainingAttempts,
        },
        { status: 401 }
      );
    }

    // 7. Mandatory TOTP 2FA Gate for ADMIN logins
    if (user.role === "ADMIN") {
      let secret = user.totp_secret;
      let qrDataUrl: string | undefined;
      let otpAuthUri: string | undefined;

      if (!secret) {
        secret = generateTotpSecret();
        await updateUser(user.id, { totp_secret: secret, totp_enabled: false });
      }

      if (!user.totp_enabled) {
        otpAuthUri = buildOtpAuthUri(user.username, secret, "CricScore");
        qrDataUrl = await QRCode.toDataURL(otpAuthUri, {
          width: 200,
          margin: 1,
          color: { dark: "#0F172A", light: "#FFFFFF" },
        });
      }

      const pendingToken = await signPending2FAToken(user.id, user.username);
      const response = NextResponse.json({
        requires2FA: true,
        totpEnabled: user.totp_enabled,
        username: user.username,
        setupQrDataUrl: qrDataUrl,
        setupSecret: !user.totp_enabled ? secret : undefined,
        message: "Password verified. Enter your 6-digit TOTP authenticator code.",
      });
      attachPending2FACookie(response, pendingToken, request.url);
      return response;
    }

    // 8. Standard non-admin login success -> issue HTTP-only JWT cookie
    await Promise.all([
      resetAccountLoginState(user.id, ip),
      clearIpRateLimit(ip, "login"),
    ]);

    const capBounds = createSessionCapBounds(user.role);
    const sessionPayload = {
      sub: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      displayName: user.display_name,
      teamId: user.team_id,
      twoFactorVerified: false,
      sessionStartedAt: capBounds.sessionStartedAt,
      sessionExpiresAt: capBounds.sessionExpiresAt,
    };
    const [token, refreshToken, capToken] = await Promise.all([
      signSessionToken(sessionPayload),
      signRefreshToken(sessionPayload, capBounds),
      signSessionCapToken({
        sub: user.id,
        role: user.role,
        sessionStartedAt: capBounds.sessionStartedAt,
        sessionExpiresAt: capBounds.sessionExpiresAt,
      }),
    ]);

    const redirectTo =
      user.role === "TEAM"
        ? "/team"
        : user.role === "CONTROLLER"
          ? "/controller"
          : "/dashboard";

    const response = NextResponse.json({
      requires2FA: false,
      user: sanitizeUser(user),
      redirectTo,
    });
    attachSessionCookie(response, token, request.url, user.role);
    attachRefreshCookie(response, refreshToken, request.url, capBounds.ttlSeconds);
    attachSessionCapCookie(response, capToken, capBounds.ttlSeconds, request.url);
    clearGuestFirstSeenCookie(response, request.url);
    return response;
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json(
      { error: "Internal authentication error." },
      { status: 500 }
    );
  }
}

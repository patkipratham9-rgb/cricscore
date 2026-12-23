import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { validateComplianceSubmission } from "@/lib/compliance";
import {
  attachRefreshCookie,
  attachSessionCapCookie,
  attachSessionCookie,
  clearGuestFirstSeenCookie,
  createSessionCapBounds,
  signRefreshToken,
  signSessionCapToken,
  signSessionToken,
} from "@/lib/security/jwt";
import { hashPassword, validatePasswordStrength } from "@/lib/security/password";
import { getClientIp } from "@/lib/security/rate-limit";
import { validateHoneypot, verifyTurnstileToken } from "@/lib/security/turnstile";
import { checkIpRateLimit, createUser, recordIpFailure, sanitizeUser } from "@/lib/store";

const registerSchema = z.object({
  username: z
    .string()
    .min(3, "Username must be at least 3 characters.")
    .max(40)
    .regex(/^[a-zA-Z0-9_.-]+$/, "Username may only contain letters, numbers, _, ., -"),
  email: z.string().email("Valid email is required."),
  displayName: z.string().min(2, "Display name is required.").max(80),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
  dateOfBirth: z.string().max(32).optional().nullable(),
  age: z.number().int().min(1).max(120).optional().nullable(),
  acceptedTerms: z.boolean().optional(),
  guardianConsent: z.boolean().optional(),
  guardianEmail: z.string().max(160).optional().nullable(),
  turnstileToken: z.string().optional(),
  website: z.string().optional(),
  company_fax: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  try {
    const body = await request.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid registration fields." },
        { status: 400 }
      );
    }

    const {
      username,
      email,
      displayName,
      password,
      dateOfBirth,
      age,
      acceptedTerms,
      guardianConsent,
      guardianEmail,
      turnstileToken,
      website,
      company_fax,
    } = parsed.data;

    const compliance = validateComplianceSubmission({
      acceptedTerms,
      dateOfBirth,
      age,
      guardianConsent,
      guardianEmail,
      requireAgeOrDob: true,
    });
    if (!compliance.ok) {
      return NextResponse.json({ error: compliance.error }, { status: 400 });
    }

    const hp = validateHoneypot({ website, company_fax });
    if (!hp.passed) {
      await recordIpFailure(ip, "register");
      return NextResponse.json(
        { error: "Automated registration rejected." },
        { status: 403 }
      );
    }

    const ipLimit = await checkIpRateLimit(ip, "register");
    if (ipLimit.blocked) {
      return NextResponse.json(
        { error: "Too many registration attempts. Please try again later." },
        { status: 429 }
      );
    }

    const botCheck = await verifyTurnstileToken(turnstileToken, ip);
    if (!botCheck.passed) {
      return NextResponse.json(
        { error: botCheck.reason || "Turnstile verification failed." },
        { status: 403 }
      );
    }

    const pwError = validatePasswordStrength(password);
    if (pwError) {
      return NextResponse.json({ error: pwError }, { status: 400 });
    }

    // Hash password with bcryptjs (salt rounds = 12)
    const passwordHash = await hashPassword(password);

    // Public sign-ups always receive the standard USER role (never ADMIN/TEAM/CONTROLLER)
    const created = await createUser({
      username,
      email,
      password_hash: passwordHash,
      role: "USER",
      display_name: displayName,
    });

    const capBounds = createSessionCapBounds(created.role);
    const sessionPayload = {
      sub: created.id,
      username: created.username,
      email: created.email,
      role: created.role,
      displayName: created.display_name,
      teamId: null,
      twoFactorVerified: false,
      sessionStartedAt: capBounds.sessionStartedAt,
      sessionExpiresAt: capBounds.sessionExpiresAt,
    };
    const [token, refreshToken, capToken] = await Promise.all([
      signSessionToken(sessionPayload),
      signRefreshToken(sessionPayload, capBounds),
      signSessionCapToken({
        sub: created.id,
        role: created.role,
        sessionStartedAt: capBounds.sessionStartedAt,
        sessionExpiresAt: capBounds.sessionExpiresAt,
      }),
    ]);

    const response = NextResponse.json(
      { user: sanitizeUser(created), redirectTo: "/dashboard" },
      { status: 201 }
    );
    attachSessionCookie(response, token, request.url, created.role);
    attachRefreshCookie(response, refreshToken, request.url, capBounds.ttlSeconds);
    attachSessionCapCookie(response, capToken, capBounds.ttlSeconds, request.url);
    clearGuestFirstSeenCookie(response, request.url);
    return response;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Registration failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

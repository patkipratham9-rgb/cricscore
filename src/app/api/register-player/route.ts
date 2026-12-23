import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { calculateExactAge, validateComplianceSubmission } from "@/lib/compliance";
import { requireRole } from "@/lib/security/auth-guard";
import { getClientIp } from "@/lib/security/rate-limit";
import { validateHoneypot, verifyTurnstileToken } from "@/lib/security/turnstile";
import {
  checkIpRateLimit,
  createPlayer,
  DuplicatePlayerRegistrationError,
  findActivePlayerRegistrationByUser,
  recordIpFailure,
} from "@/lib/store";
import type { PlayerRecord } from "@/types";

const registerPlayerSchema = z.object({
  name: z.string().trim().min(2, "Full name must be at least 2 characters.").max(120),
  age: z.number().int().min(10).max(75).nullable().optional(),
  date_of_birth: z.string().max(32).nullable().optional(),
  contact_phone: z.string().trim().min(6, "Enter a valid phone number.").max(40),
  contact_email: z.string().trim().email("Enter a valid email address.").max(160),
  jersey_number: z.number().int().min(0).max(999).nullable().optional(),
  role: z.enum(["BATTER", "BOWLER", "ALL_ROUNDER", "WICKET_KEEPER"]),
  nationality: z.string().trim().max(64).optional(),
  batting_style: z.string().trim().min(2).max(64),
  bowling_style: z.string().trim().min(2).max(64),
  stats_summary: z
    .string()
    .trim()
    .min(10, "Provide a brief stats summary (min 10 characters).")
    .max(800),
  photo_url: z.string().trim().max(1000).optional(),
  acceptedTerms: z.boolean().optional(),
  guardianConsent: z.boolean().optional(),
  guardianEmail: z.string().max(160).optional().nullable(),
  turnstileToken: z.string().optional(),
  website: z.string().optional(),
  company_fax: z.string().optional(),
});

function buildExistingRegistrationSummary(player: PlayerRecord) {
  const registrationId = player.id.slice(0, 8).toUpperCase();
  return {
    registrationId,
    referenceId: `REG-${registrationId}`,
    name: player.name,
    role: player.role,
    photoUrl: player.photo_url || "",
    registrationStatus: player.registration_status || "PENDING",
    auctionStatus: player.auction_status,
    basePrice: player.base_price,
    soldPrice: player.sold_price || player.auction_price || 0,
    contact: player.contact_email || player.contact_phone || "",
  };
}

export async function POST(request: NextRequest) {
  const guard = await requireRole(["USER", "TEAM", "CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    // Enforce single active registration per authenticated user
    const existing = await findActivePlayerRegistrationByUser(guard.session.sub);
    if (existing) {
      const summary = buildExistingRegistrationSummary(existing);
      return NextResponse.json(
        {
          error: `You already have an active auction registration (${summary.referenceId}).`,
          ...summary,
          existingRegistration: summary,
        },
        { status: 409 }
      );
    }

    const body = await request.json();
    const clientIp = getClientIp(request);

    const hp = validateHoneypot({
      website: body?.website,
      company_fax: body?.company_fax,
    });
    if (!hp.passed) {
      await recordIpFailure(clientIp, "register-player");
      return NextResponse.json(
        { error: "Automated bot submission rejected." },
        { status: 403 }
      );
    }

    const ipLimit = await checkIpRateLimit(clientIp, "register-player");
    if (ipLimit.blocked) {
      return NextResponse.json(
        { error: "Too many registration attempts. Try again in 15 minutes." },
        { status: 429 }
      );
    }

    const parsed = registerPlayerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid registration details." },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const compliance = validateComplianceSubmission({
      acceptedTerms: data.acceptedTerms,
      dateOfBirth: data.date_of_birth,
      age: data.age,
      guardianConsent: data.guardianConsent,
      guardianEmail: data.guardianEmail,
      requireAgeOrDob: true,
    });
    if (!compliance.ok) {
      return NextResponse.json({ error: compliance.error }, { status: 400 });
    }

    const turnstile = await verifyTurnstileToken(data.turnstileToken, clientIp);
    if (!turnstile.passed) {
      await recordIpFailure(clientIp, "register-player");
      return NextResponse.json(
        { error: turnstile.reason || "Human verification failed." },
        { status: 403 }
      );
    }

    const photoUrl = data.photo_url?.trim() || "";
    if (
      photoUrl &&
      !photoUrl.startsWith("/m/p/") &&
      !photoUrl.startsWith("/_m/p/") &&
      !photoUrl.startsWith("/api/uploads/player-photo/") &&
      !photoUrl.startsWith("https://")
    ) {
      return NextResponse.json({ error: "Invalid player photo URL." }, { status: 400 });
    }

    const derivedAge = calculateExactAge(data.date_of_birth, data.age);
    const boundedAge =
      derivedAge !== null && derivedAge >= 10 && derivedAge <= 75
        ? derivedAge
        : null;

    const player = await createPlayer({
      name: data.name,
      photo_url: photoUrl,
      age: boundedAge,
      date_of_birth: data.date_of_birth || null,
      contact_phone: data.contact_phone,
      contact_email: data.contact_email,
      registered_by_user_id: guard.session.sub,
      jersey_number: data.jersey_number ?? null,
      role: data.role,
      nationality: data.nationality || "India",
      batting_style: data.batting_style,
      bowling_style: data.bowling_style,
      stats_summary: data.stats_summary,
      registration_status: "PENDING",
      auction_status: "POOL",
      base_price: 0,
      team_id: null,
      is_captain: false,
      is_playing_xi: false,
    });

    const summary = buildExistingRegistrationSummary(player);
    return NextResponse.json(
      {
        player,
        ...summary,
        existingRegistration: summary,
      },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof DuplicatePlayerRegistrationError) {
      const summary = buildExistingRegistrationSummary(err.existingPlayer);
      return NextResponse.json(
        {
          error: err.message,
          ...summary,
          existingRegistration: summary,
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to submit player registration.",
      },
      { status: 400 }
    );
  }
}

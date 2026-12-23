import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/security/auth-guard";
import { getClientIp } from "@/lib/security/rate-limit";
import { validateHoneypot, verifyTurnstileToken } from "@/lib/security/turnstile";
import {
  checkIpRateLimit,
  createContactMessage,
  recordIpFailure,
} from "@/lib/store";

const contactSchema = z.object({
  name: z.string().trim().min(2, "Please enter your name.").max(120),
  email: z.string().trim().email("Please enter a valid email address.").max(160),
  category: z
    .enum([
      "TOURNAMENT_OPS",
      "FRANCHISE_AUCTION",
      "SCORING_ISSUE",
      "MEDIA_BROADCAST",
      "PRIVACY_REQUEST",
      "GENERAL",
    ])
    .default("GENERAL"),
  subject: z.string().trim().min(3, "Subject must be at least 3 characters.").max(180),
  message: z
    .string()
    .trim()
    .min(10, "Message must be at least 10 characters.")
    .max(3000),
  turnstileToken: z.string().optional(),
  website: z.string().optional(),
  company_fax: z.string().optional(),
});

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  try {
    const [session, body] = await Promise.all([
      getServerSession(),
      request.json(),
    ]);

    const parsed = contactSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid contact submission." },
        { status: 400 }
      );
    }

    const hp = validateHoneypot({
      website: parsed.data.website,
      company_fax: parsed.data.company_fax,
    });
    if (!hp.passed) {
      await recordIpFailure(ip, "contact");
      return NextResponse.json(
        { error: "Automated submission rejected." },
        { status: 403 }
      );
    }

    const ipLimit = await checkIpRateLimit(ip, "contact");
    if (ipLimit.blocked) {
      return NextResponse.json(
        { error: "Too many messages submitted. Try again shortly." },
        { status: 429 }
      );
    }

    const botCheck = await verifyTurnstileToken(parsed.data.turnstileToken, ip);
    if (!botCheck.passed) {
      return NextResponse.json(
        { error: botCheck.reason || "Human verification failed." },
        { status: 403 }
      );
    }

    const saved = await createContactMessage({
      user_id: session?.sub ?? null,
      name: parsed.data.name,
      email: parsed.data.email,
      category: parsed.data.category,
      subject: parsed.data.subject,
      message: parsed.data.message,
      client_ip: ip,
    });

    return NextResponse.json(
      {
        ok: true,
        ticketId: saved.ticket_code,
        ticketCode: saved.ticket_code,
        createdAt: saved.created_at,
        savedToAccount: Boolean(session),
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to submit message." },
      { status: 500 }
    );
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getClientIp } from "@/lib/security/rate-limit";
import {
  checkIpRateLimit,
  findContactMessageByTicket,
  recordIpFailure,
} from "@/lib/store";

const statusLookupSchema = z.object({
  ticketCode: z
    .string()
    .trim()
    .min(4, "Enter a valid Ticket ID (e.g. CRS-123ABC).")
    .max(32),
  email: z.string().trim().email("Enter the email used when submitting the ticket."),
});

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  try {
    const ipLimit = await checkIpRateLimit(ip, "contact-status");
    if (ipLimit.blocked) {
      return NextResponse.json(
        { error: "Too many lookup attempts. Please wait a few minutes and try again." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = statusLookupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid lookup request." },
        { status: 400 }
      );
    }

    const ticket = await findContactMessageByTicket(
      parsed.data.ticketCode.replace(/^#/, ""),
      parsed.data.email
    );
    if (!ticket) {
      await recordIpFailure(ip, "contact-status");
      return NextResponse.json(
        { error: "No inquiry found matching that Ticket ID and Email Address." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { ticket },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to check ticket status right now." },
      { status: 500 }
    );
  }
}

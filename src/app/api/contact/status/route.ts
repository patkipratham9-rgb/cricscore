import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/security/auth-guard";
import { getClientIp } from "@/lib/security/rate-limit";
import {
  checkIpRateLimit,
  findContactMessageByTicket,
  recordIpFailure,
  saveUserTicketReference,
} from "@/lib/store";

const statusLookupSchema = z.object({
  ticketCode: z
    .string()
    .trim()
    .min(4, "Enter a valid Ticket ID (e.g. TKT-123ABC).")
    .max(32),
  email: z.string().trim().email().optional().or(z.literal("")),
});

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  try {
    const ipLimit = await checkIpRateLimit(ip, "contact-status");
    if (ipLimit.blocked) {
      return NextResponse.json(
        { error: "Too many lookup attempts. Try again shortly." },
        { status: 429 }
      );
    }

    const [session, body] = await Promise.all([
      getServerSession(),
      request.json(),
    ]);

    const parsed = statusLookupSchema.safeParse({
      ticketCode: body?.ticketId || body?.ticketCode,
      email: body?.email || "",
    });
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid lookup request." },
        { status: 400 }
      );
    }

    const result = await findContactMessageByTicket(parsed.data.ticketCode, {
      email: parsed.data.email || session?.email || "",
      userId: session?.sub ?? null,
      isAdmin: session?.role === "ADMIN",
    });

    if (result.forbidden) {
      return NextResponse.json(
        { error: "You can only track your own support tickets." },
        { status: 403 }
      );
    }

    if (!result.ticket) {
      await recordIpFailure(ip, "contact-status");
      return NextResponse.json(
        { error: "No inquiry found matching that Ticket ID." },
        { status: 404 }
      );
    }

    if (session) {
      await saveUserTicketReference(session.sub, result.ticket.ticket_code).catch(
        () => {}
      );
    }

    return NextResponse.json(
      {
        ticket: result.ticket,
        savedToAccount: Boolean(session),
      },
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

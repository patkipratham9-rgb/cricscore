import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getClientIp } from "@/lib/security/rate-limit";
import {
  checkIpRateLimit,
  listAuctionBids,
  listPlayers,
  listTeams,
  recordIpFailure,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const lookupSchema = z.object({
  referenceId: z.string().trim().min(4).max(32),
  contact: z.string().trim().min(4).max(160),
});

function normalizeDigits(raw: string): string {
  return raw.replace(/\D/g, "");
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rate = await checkIpRateLimit(ip, "player-status");
    if (rate.blocked) {
      return NextResponse.json(
        { error: "Too many status checks. Please try again in a few minutes." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = lookupSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter a valid Reference ID (e.g. REG-C5CCD574) and your registered email or phone." },
        { status: 400 }
      );
    }

    const cleanedRef = parsed.data.referenceId
      .toUpperCase()
      .replace(/^REG-/, "")
      .trim();
    const rawContact = parsed.data.contact.trim().toLowerCase();
    const contactDigits = normalizeDigits(rawContact);

    const [players, teams] = await Promise.all([listPlayers(), listTeams()]);

    const player = players.find((p) => {
      const refMatch = p.id.slice(0, 8).toUpperCase() === cleanedRef;
      if (!refMatch) return false;
      const emailMatch =
        Boolean(p.contact_email) &&
        p.contact_email!.trim().toLowerCase() === rawContact;
      const phoneDigits = p.contact_phone ? normalizeDigits(p.contact_phone) : "";
      const phoneMatch =
        contactDigits.length >= 7 &&
        phoneDigits.length >= 7 &&
        (phoneDigits === contactDigits ||
          phoneDigits.endsWith(contactDigits) ||
          contactDigits.endsWith(phoneDigits));
      return emailMatch || phoneMatch;
    });

    if (!player) {
      await recordIpFailure(ip, "player-status");
      return NextResponse.json(
        {
          error:
            "No registration found matching that Reference ID and Email/Phone. Double-check both fields.",
        },
        { status: 404 }
      );
    }

    const teamMap = new Map(teams.map((t) => [t.id, t]));
    const assignedTeam = player.team_id ? teamMap.get(player.team_id) || null : null;

    let currentHighestBid: number | null = null;
    let leadingTeam: {
      name: string;
      short_code: string;
      logo_url?: string;
      primary_color: string;
    } | null = null;

    if (player.auction_status === "ON_BLOCK") {
      const bids = await listAuctionBids(player.id);
      const activeBid = bids.find((b) => b.status === "ACTIVE") || null;
      if (activeBid) {
        currentHighestBid = activeBid.bid_amount;
        const lt = teamMap.get(activeBid.team_id);
        if (lt) {
          leadingTeam = {
            name: lt.name,
            short_code: lt.short_code,
            logo_url: lt.logo_url,
            primary_color: lt.primary_color,
          };
        }
      }
    }

    return NextResponse.json(
      {
        status: {
          reference_id: `REG-${player.id.slice(0, 8).toUpperCase()}`,
          name: player.name,
          photo_url: player.photo_url || "",
          role: player.role,
          jersey_number: player.jersey_number,
          batting_style: player.batting_style,
          bowling_style: player.bowling_style,
          registration_status: player.registration_status || "APPROVED",
          auction_status: player.auction_status,
          base_price: player.base_price,
          sold_price: player.sold_price || player.auction_price || 0,
          bid_count: player.bid_count || 0,
          team: assignedTeam
            ? {
                name: assignedTeam.name,
                short_code: assignedTeam.short_code,
                logo_url: assignedTeam.logo_url,
                primary_color: assignedTeam.primary_color,
              }
            : null,
          current_highest_bid: currentHighestBid,
          leading_team: leadingTeam,
          created_at: player.created_at,
          updated_at: player.updated_at,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not check registration status.",
      },
      { status: 400 }
    );
  }
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/security/auth-guard";
import {
  getAuctionConsoleSnapshot,
  setAuctionLiveStatus,
} from "@/lib/store";

export const dynamic = "force-dynamic";

const auctionStatusSchema = z.object({
  action: z.enum(["END", "REOPEN"]),
});

export async function POST(request: NextRequest) {
  const guard = await requireRole(["CONTROLLER", "ADMIN"]);
  if ("error" in guard) return guard.error;

  try {
    const body = await request.json();
    const parsed = auctionStatusSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Action must be END or REOPEN." },
        { status: 400 }
      );
    }

    await setAuctionLiveStatus(parsed.data.action);
    const snapshot = await getAuctionConsoleSnapshot();
    return NextResponse.json({
      ok: true,
      action: parsed.data.action,
      snapshot,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to update auction status.",
      },
      { status: 400 }
    );
  }
}

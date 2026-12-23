import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/security/auth-guard";
import { getPublicAuctionViewerPayload } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getServerSession();
    const payload = await getPublicAuctionViewerPayload(session);
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to load live auction view.",
      },
      { status: 500 }
    );
  }
}

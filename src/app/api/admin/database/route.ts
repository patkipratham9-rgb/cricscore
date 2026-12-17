import { NextResponse, type NextRequest } from "next/server";
import {
  INSPECTABLE_TABLES,
  inspectDatabaseState,
  isInspectableTable,
} from "@/lib/database-inspector.server";
import { requireRole } from "@/lib/security/auth-guard";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guard = await requireRole(["ADMIN"]);
  if ("error" in guard) return guard.error;

  const tableParam = request.nextUrl.searchParams.get("table");
  if (tableParam && !isInspectableTable(tableParam)) {
    return NextResponse.json(
      {
        error: `Invalid table requested. Allowed tables: ${INSPECTABLE_TABLES.join(", ")}.`,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const limitParam = request.nextUrl.searchParams.get("limit");
  let safeLimit: number | "all" | undefined;
  if (limitParam === "all") {
    safeLimit = "all";
  } else if (limitParam) {
    const parsedLimit = Number.parseInt(limitParam, 10);
    safeLimit = Number.isFinite(parsedLimit) ? parsedLimit : undefined;
  }

  const payload = await inspectDatabaseState({
    table: tableParam,
    limit: safeLimit,
  });

  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      Pragma: "no-cache",
    },
  });
}

import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/security/auth-guard";
import {
  computeAuctionCompletionState,
  getTeamById,
  getTournamentConfig,
  listPlayers,
  listTeams,
} from "@/lib/store";

export const dynamic = "force-dynamic";

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

function formatRoleLabel(role: string): string {
  switch (role) {
    case "BATTER":
      return "Batsman";
    case "BOWLER":
      return "Bowler";
    case "ALL_ROUNDER":
      return "All-Rounder";
    case "WICKET_KEEPER":
      return "Wicket-Keeper";
    default:
      return role;
  }
}

export async function GET(request: NextRequest) {
  const guard = await requireRole(["TEAM", "ADMIN"]);
  if ("error" in guard) return guard.error;

  const { session } = guard;
  const requestedTeamId = request.nextUrl.searchParams.get("teamId");
  const allTeams = await listTeams();

  const effectiveTeamId =
    session.role === "TEAM"
      ? session.teamId
      : requestedTeamId || allTeams[0]?.id || null;

  if (!effectiveTeamId) {
    return NextResponse.json(
      { error: "No team associated with this account." },
      { status: 404 }
    );
  }

  const [config, team, allPlayers] = await Promise.all([
    getTournamentConfig(),
    getTeamById(effectiveTeamId),
    listPlayers(),
  ]);

  if (!team) {
    return NextResponse.json({ error: "Team not found." }, { status: 404 });
  }

  const auctionState = computeAuctionCompletionState(config, allPlayers);
  if (!auctionState.auctionCompleted) {
    return NextResponse.json(
      {
        error:
          "Player list download unlocks once the auction is completed.",
      },
      { status: 409 }
    );
  }

  const squad = allPlayers
    .filter((p) => p.team_id === team.id)
    .sort((a, b) => {
      const priceDiff =
        (b.sold_price || b.auction_price || 0) -
        (a.sold_price || a.auction_price || 0);
      if (priceDiff !== 0) return priceDiff;
      return a.name.localeCompare(b.name);
    });

  if (squad.length === 0) {
    return NextResponse.json(
      { error: "No players acquired by this team yet." },
      { status: 400 }
    );
  }

  const purseSpent = Math.max(0, team.purse_limit - team.purse_remaining);
  const generatedAt = new Date().toISOString().replace("T", " ").slice(0, 19) + " UTC";

  const lines: string[] = [];
  lines.push(
    [
      "Tournament",
      config.tournament_name,
      "Season",
      config.season_label,
    ]
      .map(escapeCsvCell)
      .join(",")
  );
  lines.push(
    [
      "Team Name",
      team.name,
      "Short Code",
      team.short_code,
      "Team Principal",
      team.principal_name,
    ]
      .map(escapeCsvCell)
      .join(",")
  );
  lines.push(
    [
      "Squad Size",
      `${squad.length}/${team.max_squad_size || 15}`,
      "Purse Limit (INR)",
      team.purse_limit,
      "Purse Spent (INR)",
      purseSpent,
      "Purse Remaining (INR)",
      team.purse_remaining,
      "Generated",
      generatedAt,
    ]
      .map(escapeCsvCell)
      .join(",")
  );
  lines.push("");

  const headers = [
    "S.No",
    "Jersey #",
    "Player Name",
    "Role",
    "Captain",
    "Playing XI",
    "Age",
    "Nationality",
    "Batting Style",
    "Bowling Style",
    "Base Price (INR)",
    "Sold Price (INR)",
    "Auction Status",
    "Contact Email",
    "Contact Phone",
    "Career Summary",
  ];
  lines.push(headers.map(escapeCsvCell).join(","));

  squad.forEach((p, idx) => {
    const soldPrice = Math.max(0, p.sold_price || p.auction_price || 0);
    lines.push(
      [
        idx + 1,
        p.jersey_number !== null ? p.jersey_number : "",
        p.name,
        formatRoleLabel(p.role),
        p.is_captain ? "Yes" : "No",
        p.is_playing_xi ? "Yes" : "No",
        p.age ?? "",
        p.nationality || "",
        p.batting_style || "",
        p.bowling_style || "",
        p.base_price || 0,
        soldPrice,
        p.auction_status,
        p.contact_email || "",
        p.contact_phone || "",
        p.stats_summary || "",
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  });

  const totalSold = squad.reduce(
    (sum, p) => sum + Math.max(0, p.sold_price || p.auction_price || 0),
    0
  );
  lines.push("");
  lines.push(
    [
      "TOTAL",
      "",
      `${squad.length} Players`,
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      totalSold,
      "",
      "",
      "",
      "",
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  // Prefix UTF-8 BOM so Excel displays INR symbols and international names cleanly
  const csvContent = "\uFEFF" + lines.join("\r\n");
  const slug = (team.short_code || team.name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "team";
  const filename = `${slug}-auction-players.csv`;

  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

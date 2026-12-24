import fs from "fs/promises";
import path from "path";
import { getCloudflareEnv } from "@/lib/cloudflare-env";
import {
  getSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import {
  getDashboardSnapshot,
  listPlayerTournamentRecords,
  listPlayers,
  listUsers,
} from "@/lib/store";

export const INSPECTABLE_TABLES = [
  "users",
  "teams",
  "players",
  "matches",
  "player_match_stats",
  "player_tournament_records",
  "auction_bids",
] as const;

export type InspectableTableName = (typeof INSPECTABLE_TABLES)[number];

export const SENSITIVE_COLUMNS = new Set<string>([
  "password_hash",
  "totp_secret",
  "two_fa_secret",
  "two_factor_secret",
  "password",
  "secret",
]);

export interface TableCountSummary {
  table: InspectableTableName;
  count: number;
  error?: string;
}

export interface StorageBucketStatus {
  bucket: "player-photos";
  status: "AVAILABLE" | "MISSING" | "ERROR" | "FALLBACK";
  isPublic: boolean;
  fileSizeLimitBytes: number | null;
  allowedMimeTypes: string[] | null;
  objectCount: number | null;
  detail: string;
}

export interface DatabaseInspectorPayload {
  checkedAt: string;
  provider: "supabase" | "cloudflare-d1" | "local-fallback";
  supabase: {
    configured: boolean;
    connected: boolean;
    latencyMs: number | null;
    host: string | null;
    error: string | null;
  };
  storage: StorageBucketStatus;
  tableCounts: TableCountSummary[];
  selectedTable: InspectableTableName;
  limit: number | "all";
  columns: string[];
  rows: Record<string, unknown>[];
  excludedColumns: string[];
  readOnly: true;
}

const TABLE_SAFE_SELECT: Record<InspectableTableName, string> = {
  users:
    "id,username,email,role,display_name,team_id,totp_enabled,failed_login_attempts,locked_until,last_login_at,is_active,created_at,updated_at",
  teams:
    "id,name,short_code,principal_name,principal_email,purse_limit,purse_remaining,matches_played,matches_won,matches_lost,points,net_run_rate,created_at,updated_at",
  players:
    "id,name,role,jersey_number,team_id,registration_status,auction_status,base_price,sold_price,matches_played,runs_scored,wickets_taken,created_at,updated_at",
  matches:
    "id,match_number,title,venue,status,overs_limit,team_a_id,team_b_id,team_a_runs,team_a_wickets,team_a_overs,team_b_runs,team_b_wickets,team_b_overs,winner_team_id,scheduled_at,updated_at",
  player_match_stats:
    "id,match_id,player_id,team_id,runs,balls_faced,fours,sixes,overs_bowled,runs_conceded,wickets,created_at,updated_at",
  player_tournament_records:
    "player_id,runs,balls_faced,fours,sixes,wickets,overs_bowled,runs_conceded,highest_score,best_bowling,matches_played,mvp_points,updated_at",
  auction_bids:
    "id,player_id,team_id,bid_amount,bid_count,increment_applied,status,placed_by_user_id,created_at",
};

const TABLE_ORDER_COLUMN: Record<InspectableTableName, string> = {
  users: "created_at",
  teams: "created_at",
  players: "created_at",
  matches: "scheduled_at",
  player_match_stats: "updated_at",
  player_tournament_records: "updated_at",
  auction_bids: "created_at",
};

export function isInspectableTable(value: string | null | undefined): value is InspectableTableName {
  return Boolean(value && (INSPECTABLE_TABLES as readonly string[]).includes(value));
}

export function scrubSensitiveRow(row: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (SENSITIVE_COLUMNS.has(key.toLowerCase())) {
      continue;
    }
    clean[key] = value;
  }
  return clean;
}

function deriveColumns(rows: Record<string, unknown>[], fallbackSelect: string): string[] {
  if (rows.length > 0) {
    return Object.keys(rows[0]).filter((k) => !SENSITIVE_COLUMNS.has(k.toLowerCase()));
  }
  return fallbackSelect
    .split(",")
    .map((c) => c.trim())
    .filter((c) => c && !SENSITIVE_COLUMNS.has(c.toLowerCase()));
}

async function inspectFallbackStorage(): Promise<StorageBucketStatus> {
  const cfEnv = await getCloudflareEnv();
  if (cfEnv?.MEDIA_KV) {
    return {
      bucket: "player-photos",
      status: "FALLBACK",
      isPublic: false,
      fileSizeLimitBytes: 5 * 1024 * 1024,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      objectCount: null,
      detail: "Using Cloudflare Workers KV fallback (Supabase Storage not configured).",
    };
  }

  const localDir = path.join(process.cwd(), ".local-data", "uploads", "player-photos");
  try {
    const files = await fs.readdir(localDir);
    return {
      bucket: "player-photos",
      status: "FALLBACK",
      isPublic: false,
      fileSizeLimitBytes: 5 * 1024 * 1024,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      objectCount: files.length,
      detail: `Using local filesystem fallback (${files.length} file(s) stored locally; Supabase Storage not configured).`,
    };
  } catch {
    return {
      bucket: "player-photos",
      status: "FALLBACK",
      isPublic: false,
      fileSizeLimitBytes: 5 * 1024 * 1024,
      allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      objectCount: 0,
      detail: "Supabase Storage not configured; local upload directory initializes on first photo upload.",
    };
  }
}

let cachedStorageStatus: { value: StorageBucketStatus; expiresAt: number } | null = null;
const STORAGE_CACHE_TTL_MS = 60_000;

async function inspectSupabaseStorage(
  sb: NonNullable<ReturnType<typeof getSupabaseServerClient>>
): Promise<StorageBucketStatus> {
  if (cachedStorageStatus && cachedStorageStatus.expiresAt > Date.now()) {
    return cachedStorageStatus.value;
  }

  try {
    const [bucketRes, listRes] = await Promise.all([
      sb.storage.getBucket("player-photos"),
      sb.storage.from("player-photos").list("players", { limit: 100 }),
    ]);

    const { data: bucket, error: bucketErr } = bucketRes;
    if (bucketErr || !bucket) {
      return {
        bucket: "player-photos",
        status: bucketErr?.message?.toLowerCase().includes("not found")
          ? "MISSING"
          : "ERROR",
        isPublic: false,
        fileSizeLimitBytes: null,
        allowedMimeTypes: null,
        objectCount: null,
        detail: bucketErr?.message || "Storage bucket 'player-photos' not found.",
      };
    }

    const result: StorageBucketStatus = {
      bucket: "player-photos",
      status: "AVAILABLE",
      isPublic: Boolean(bucket.public),
      fileSizeLimitBytes: bucket.file_size_limit ?? null,
      allowedMimeTypes: bucket.allowed_mime_types ?? null,
      objectCount: Array.isArray(listRes.data) ? listRes.data.length : null,
      detail: "",
    };
    cachedStorageStatus = {
      value: result,
      expiresAt: Date.now() + STORAGE_CACHE_TTL_MS,
    };
    return result;
  } catch (err) {
    return {
      bucket: "player-photos",
      status: "ERROR",
      isPublic: false,
      fileSizeLimitBytes: null,
      allowedMimeTypes: null,
      objectCount: null,
      detail:
        err instanceof Error ? err.message : "Failed to inspect storage bucket.",
    };
  }
}

export async function inspectDatabaseState(options?: {
  table?: string | null;
  limit?: number | "all";
}): Promise<DatabaseInspectorPayload> {
  const selectedTable: InspectableTableName = isInspectableTable(options?.table)
    ? options.table
    : "users";
  const requestedLimit =
    options?.limit === "all" || (options?.limit === undefined && selectedTable === "users")
      ? "all"
      : Math.max(1, Math.min(1000, Math.floor(options?.limit ?? 20)));
  const effectiveQueryLimit = requestedLimit === "all" ? 1000 : requestedLimit;
  const checkedAt = new Date().toISOString();
  const excludedColumns = ["password_hash", "two_fa_secret", "totp_secret"];

  const configured = isSupabaseServerConfigured();
  const sb = getSupabaseServerClient();

  if (configured && sb) {
    const selectCols = TABLE_SAFE_SELECT[selectedTable];
    const orderCol = TABLE_ORDER_COLUMN[selectedTable];

    const dbStart = Date.now();

    // Run all 3 checks in parallel: 1-RPC table counts + selected table rows + cached Storage check
    const countsPromise: Promise<TableCountSummary[]> = (async () => {
      const { data: rpcCounts, error: rpcErr } = await sb.rpc(
        "get_admin_table_counts"
      );
      if (!rpcErr && Array.isArray(rpcCounts)) {
        const countMap = new Map<string, number>();
        for (const item of rpcCounts as Array<{
          table_name?: string;
          row_count?: number | string;
        }>) {
          if (item.table_name) {
            countMap.set(item.table_name, Number(item.row_count ?? 0));
          }
        }
        return INSPECTABLE_TABLES.map((table) => ({
          table,
          count: countMap.get(table) ?? 0,
        }));
      }
      // Graceful fallback if RPC is unavailable
      return Promise.all(
        INSPECTABLE_TABLES.map(async (table) => {
          const { count, error } = await sb
            .from(table)
            .select("*", { count: "exact", head: true });
          if (error) {
            return { table, count: 0, error: error.message };
          }
          return { table, count: count ?? 0 };
        })
      );
    })();

    const rowsPromise = sb
      .from(selectedTable)
      .select(selectCols)
      .order(orderCol, { ascending: false })
      .limit(effectiveQueryLimit);

    const dbBatchPromise = Promise.all([countsPromise, rowsPromise]).then(
      ([counts, rowsRes]) => ({
        counts,
        rowsRes,
        latencyMs: Date.now() - dbStart,
      })
    );

    const [dbBatch, storage] = await Promise.all([
      dbBatchPromise,
      inspectSupabaseStorage(sb),
    ]);

    const { counts: tableCounts, rowsRes, latencyMs } = dbBatch;
    const { data: rawRows, error: rowsError } = rowsRes;
    const anyCountSucceeded = tableCounts.some((c) => !c.error);
    const firstError = tableCounts.find((c) => c.error)?.error ?? null;

    const rows = Array.isArray(rawRows)
      ? (rawRows as unknown as Record<string, unknown>[]).map(scrubSensitiveRow)
      : [];

    return {
      checkedAt,
      provider: "supabase",
      supabase: {
        configured: true,
        connected: anyCountSucceeded && !rowsError,
        latencyMs,
        host: null,
        error: rowsError?.message || (!anyCountSucceeded ? firstError : null),
      },
      storage,
      tableCounts,
      selectedTable,
      limit: requestedLimit,
      columns: deriveColumns(rows, selectCols),
      rows,
      excludedColumns,
      readOnly: true,
    };
  }

  // Fallback inspection (Cloudflare D1 or local JSON store) when Supabase env vars are unset
  const start = Date.now();
  const [cfEnv, snapshot, allPlayers, users, tournamentRecords, storage] = await Promise.all([
    getCloudflareEnv(),
    getDashboardSnapshot(),
    listPlayers(),
    listUsers(),
    listPlayerTournamentRecords(),
    inspectFallbackStorage(),
  ]);

  const tournamentRecordList = Object.values(tournamentRecords);

  // Build synthetic player_match_stats preview from matches/records when in local/D1 mode
  const matchStatsRows: Record<string, unknown>[] = [];
  for (const m of snapshot.matches) {
    const balls = snapshot.recentBalls[m.id] || [];
    const perPlayer = new Map<string, { runs: number; balls: number; fours: number; sixes: number; wickets: number }>();
    for (const b of balls) {
      if (b.striker_id) {
        const cur = perPlayer.get(b.striker_id) || { runs: 0, balls: 0, fours: 0, sixes: 0, wickets: 0 };
        cur.runs += b.runs_off_bat;
        if (b.legal_ball) cur.balls += 1;
        if (b.runs_off_bat === 4) cur.fours += 1;
        if (b.runs_off_bat === 6) cur.sixes += 1;
        perPlayer.set(b.striker_id, cur);
      }
      if (b.bowler_id && b.is_wicket) {
        const cur = perPlayer.get(b.bowler_id) || { runs: 0, balls: 0, fours: 0, sixes: 0, wickets: 0 };
        cur.wickets += 1;
        perPlayer.set(b.bowler_id, cur);
      }
    }
    for (const [playerId, st] of perPlayer.entries()) {
      matchStatsRows.push({
        match_id: m.id,
        player_id: playerId,
        runs: st.runs,
        balls_faced: st.balls,
        fours: st.fours,
        sixes: st.sixes,
        wickets: st.wickets,
        updated_at: m.updated_at,
      });
    }
  }

  const datasets: Record<InspectableTableName, Record<string, unknown>[]> = {
    users: users.map((u) =>
      scrubSensitiveRow({
        id: u.id,
        username: u.username,
        email: u.email,
        role: u.role,
        display_name: u.display_name,
        team_id: u.team_id,
        totp_enabled: u.totp_enabled,
        failed_login_attempts: u.failed_login_attempts,
        locked_until: u.locked_until,
        last_login_at: u.last_login_at,
        is_active: u.is_active,
        created_at: u.created_at,
      })
    ),
    teams: snapshot.teams.map((t) =>
      scrubSensitiveRow({
        id: t.id,
        name: t.name,
        short_code: t.short_code,
        principal_name: t.principal_name,
        purse_limit: t.purse_limit,
        purse_remaining: t.purse_remaining,
        matches_played: t.matches_played,
        matches_won: t.matches_won,
        matches_lost: t.matches_lost,
        points: t.points,
        net_run_rate: t.net_run_rate,
        created_at: t.created_at,
      })
    ),
    players: allPlayers.map((p) =>
      scrubSensitiveRow({
        id: p.id,
        name: p.name,
        role: p.role,
        jersey_number: p.jersey_number,
        team_id: p.team_id,
        registration_status: p.registration_status ?? "APPROVED",
        auction_status: p.auction_status,
        base_price: p.base_price,
        sold_price: p.sold_price,
        runs_scored: p.runs_scored,
        wickets_taken: p.wickets_taken,
        created_at: p.created_at,
      })
    ),
    matches: snapshot.matches.map((m) =>
      scrubSensitiveRow({
        id: m.id,
        match_number: m.match_number,
        title: m.title,
        venue: m.venue,
        status: m.status,
        overs_limit: m.overs_limit,
        team_a_runs: m.team_a_runs ?? m.innings1_runs,
        team_a_wickets: m.team_a_wickets ?? m.innings1_wickets,
        team_b_runs: m.team_b_runs ?? m.innings2_runs,
        team_b_wickets: m.team_b_wickets ?? m.innings2_wickets,
        winner_team_id: m.winner_team_id,
        scheduled_at: m.scheduled_at,
      })
    ),
    player_match_stats: matchStatsRows.map(scrubSensitiveRow),
    player_tournament_records: tournamentRecordList.map((r) =>
      scrubSensitiveRow({
        player_id: r.player_id,
        runs: r.runs,
        balls_faced: r.balls_faced,
        fours: r.fours,
        sixes: r.sixes,
        wickets: r.wickets,
        overs_bowled: r.overs_bowled,
        highest_score: r.highest_score,
        best_bowling: r.best_bowling,
        matches_played: r.matches_played,
        mvp_points: r.mvp_points,
        updated_at: r.updated_at,
      })
    ),
    auction_bids: snapshot.auctionBids.map((b) =>
      scrubSensitiveRow({
        id: b.id,
        player_id: b.player_id,
        team_id: b.team_id,
        bid_amount: b.bid_amount,
        bid_count: b.bid_count,
        increment_applied: b.increment_applied,
        status: b.status,
        created_at: b.created_at,
      })
    ),
  };

  const tableCounts: TableCountSummary[] = INSPECTABLE_TABLES.map((table) => ({
    table,
    count: datasets[table].length,
  }));

  const selectedRows =
    requestedLimit === "all"
      ? datasets[selectedTable]
      : datasets[selectedTable].slice(0, effectiveQueryLimit);
  const latencyMs = Date.now() - start;

  return {
    checkedAt,
    provider: cfEnv?.DB ? "cloudflare-d1" : "local-fallback",
    supabase: {
      configured: false,
      connected: false,
      latencyMs,
      host: null,
      error:
        "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not configured. Showing active fallback store.",
    },
    storage,
    tableCounts,
    selectedTable,
    limit: requestedLimit,
    columns: deriveColumns(selectedRows, TABLE_SAFE_SELECT[selectedTable]),
    rows: selectedRows,
    excludedColumns,
    readOnly: true,
  };
}

import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import type {
  AuctionBidRecord,
  BallEventRecord,
  CoachingStaffMember,
  ContactMessageRecord,
  DashboardSnapshot,
  ExtraDeliveryType,
  JerseyNumberChangeRecord,
  MatchRecord,
  MatchStatus,
  MatchSubstitutionRecord,
  NotificationPreferenceRecord,
  PlayerRecord,
  PlayerRole,
  PlayerTournamentRecord,
  PublicUser,
  TeamRecord,
  TossDecision,
  TournamentConfig,
  UserNotificationRecord,
  UserRecord,
  UserRole,
  WhatsAppAlertConfig,
  WhatsAppAlertLog,
  WicketDismissalType,
} from "@/types";
import {
  type AuctionBidOptions,
  type AuctionEligibilityCode,
  type AuctionPhaseSummary,
  type AuctionRoleEligibilityResult,
  calculateNextBidDetails,
  computeAuctionPhaseState,
  DEFAULT_MAX_SQUAD_SIZE,
  DEFAULT_MIN_SLOT_RESERVE,
  evaluateTeamBidEligibility,
  type HighBandStep,
  type LowBandStep,
  type TeamSquadComposition,
  validateTeamPurseForBid,
} from "@/lib/auction";
import { createInitialLocalState, type LocalDatabaseState } from "@/lib/local-seed";
import {
  buildAuctionLotLiveEvents,
  buildAuctionOutcomeEvents,
  buildMatchReminderEvent,
  buildMatchResumedEvent,
  buildMatchScheduledEvent,
  buildMatchSuspendedEvent,
  buildNotificationIdempotencyKey,
  buildPlayerSubstitutionEvent,
  buildTossNotificationEvent,
  createDefaultNotificationPreferences,
  detectExcitingMomentEvents,
  type NotificationDraftEvent,
  shouldDeliverNotificationToUser,
} from "@/lib/notifications";
import { emitRealtimeEvent } from "@/lib/realtime-bus";
import {
  calculateNetRunRate,
  computeFullMatchPlayerStats,
  computeMatchResultSummary,
  formatOvers,
  getMatchDecisionInfo,
  isMatchDecided,
  pickBestBowlingFigure,
} from "@/lib/scoring";
import {
  ACCOUNT_LOCKOUT_MS,
  IP_MAX_ATTEMPTS,
  IP_WINDOW_MS,
  MAX_FAILED_LOGIN_ATTEMPTS,
} from "@/lib/security/rate-limit";
import {
  defaultWhatsAppConfig,
  formatBreakAlert,
  formatMatchCompletedAlert,
  formatNextMatchAlert,
  formatTestAlert,
  formatTossResultAlert,
} from "@/lib/whatsapp-alerts";
import {
  getSupabaseServerClient,
  isSupabaseServerConfigured,
} from "@/lib/supabase/server";
import { getCloudflareEnv } from "@/lib/cloudflare-env";

const DEFAULT_LOCAL_STORE_PATH = path.join(process.cwd(), ".local-data", "store.json");

function getLocalStorePath(): string {
  if (
    (process.env.NODE_ENV === "test" || process.env.VITEST === "true") &&
    process.env.CRICSCORE_TEST_STORE_PATH
  ) {
    return process.env.CRICSCORE_TEST_STORE_PATH;
  }
  return DEFAULT_LOCAL_STORE_PATH;
}

const globalForStore = globalThis as unknown as {
  __apexLocalState?: LocalDatabaseState;
  __apexLocalInitPromise?: Promise<LocalDatabaseState>;
};

export function resetLocalStoreCacheForTests(): void {
  if (process.env.NODE_ENV !== "test" && process.env.VITEST !== "true") {
    return;
  }
  globalForStore.__apexLocalState = undefined;
  globalForStore.__apexLocalInitPromise = undefined;
}

async function loadLocalState(): Promise<LocalDatabaseState> {
  // Cloudflare Workers D1 primary storage (always read fresh across edge isolates)
  const cfEnv = await getCloudflareEnv();
  if (cfEnv?.DB) {
    try {
      const row = await cfEnv.DB.prepare(
        "SELECT payload FROM app_state WHERE id = 1"
      ).first<{ payload: string }>();
      if (row?.payload) {
        return JSON.parse(row.payload) as LocalDatabaseState;
      }
    } catch {
      // Ensure table exists if newly provisioned
      await cfEnv.DB.prepare(
        "CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL)"
      ).run();
    }
    const seeded = await createInitialLocalState();
    await persistLocalState(seeded);
    return seeded;
  }

  if (globalForStore.__apexLocalState) {
    return globalForStore.__apexLocalState;
  }
  if (!globalForStore.__apexLocalInitPromise) {
    const storePath = getLocalStorePath();
    globalForStore.__apexLocalInitPromise = (async () => {
      try {
        const raw = await fs.readFile(storePath, "utf8");
        const parsed = JSON.parse(raw) as LocalDatabaseState;
        globalForStore.__apexLocalState = parsed;
        return parsed;
      } catch {
        const seeded = await createInitialLocalState();
        globalForStore.__apexLocalState = seeded;
        await persistLocalState(seeded);
        return seeded;
      }
    })();
  }
  return globalForStore.__apexLocalInitPromise;
}

async function persistLocalState(state: LocalDatabaseState): Promise<void> {
  // Cloudflare Workers D1 primary storage
  const cfEnv = await getCloudflareEnv();
  if (cfEnv?.DB) {
    const now = new Date().toISOString();
    await cfEnv.DB.prepare(
      "INSERT INTO app_state (id, payload, version, updated_at) VALUES (1, ?, 1, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, version = version + 1, updated_at = excluded.updated_at"
    )
      .bind(JSON.stringify(state), now)
      .run();
    return;
  }

  globalForStore.__apexLocalState = state;
  const storePath = getLocalStorePath();
  try {
    const dir = path.dirname(storePath);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await fs.chmod(dir, 0o700).catch(() => {});
    const tmpPath = `${storePath}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(state, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    await fs.chmod(tmpPath, 0o600).catch(() => {});
    await fs.rename(tmpPath, storePath);
    await fs.chmod(storePath, 0o600).catch(() => {});
  } catch {
    // Keep in-memory state if filesystem is read-only (e.g. serverless)
  }
}

export async function recordSecurityAuditEvent(input: {
  event_type: string;
  actor_user_id?: string | null;
  actor_role?: string | null;
  target_type?: string | null;
  target_id?: string | null;
  client_ip?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const sb = getSupabaseServerClient();
    if (sb) {
      await sb.from("security_audit_logs").insert({
        event_type: input.event_type,
        actor_user_id: input.actor_user_id ?? null,
        actor_role: input.actor_role ?? null,
        target_type: input.target_type ?? null,
        target_id: input.target_id ?? null,
        client_ip: input.client_ip ?? null,
        metadata: input.metadata ?? {},
      });
      return;
    }

    const cfEnv = await getCloudflareEnv();
    if (cfEnv?.DB) {
      await cfEnv.DB.prepare(
        "INSERT INTO security_audit_logs (id, event_type, actor_user_id, actor_role, target_type, target_id, client_ip, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
        .bind(
          crypto.randomUUID(),
          input.event_type,
          input.actor_user_id ?? null,
          input.actor_role ?? null,
          input.target_type ?? null,
          input.target_id ?? null,
          input.client_ip ?? null,
          JSON.stringify(input.metadata ?? {}),
          new Date().toISOString()
        )
        .run();
    }
  } catch {
    // Audit logging must never disrupt primary request flow
  }
}

export function sanitizeUser(user: UserRecord): PublicUser {
  const { password_hash: _pw, totp_secret: secret, ...rest } = user;
  void _pw;
  return {
    ...rest,
    totp_configured: Boolean(secret),
  };
}

export function getDataMode(): "supabase" | "local-fallback" {
  return isSupabaseServerConfigured() ? "supabase" : "local-fallback";
}

// =============================================================================
// USERS, AUTH, RATE LIMITING & LOCKOUT
// =============================================================================

export async function findUserByIdentifier(identifier: string): Promise<UserRecord | null> {
  const normalized = identifier.trim().toLowerCase();
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("users")
      .select("*")
      .or(`username.ilike.${normalized},email.ilike.${normalized}`)
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    return data as UserRecord;
  }

  const state = await loadLocalState();
  return (
    state.users.find(
      (u) =>
        u.username.toLowerCase() === normalized || u.email.toLowerCase() === normalized
    ) ?? null
  );
}

export async function findUserById(id: string): Promise<UserRecord | null> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb.from("users").select("*").eq("id", id).maybeSingle();
    return (data as UserRecord) ?? null;
  }
  const state = await loadLocalState();
  return state.users.find((u) => u.id === id) ?? null;
}

export async function listUsers(role?: UserRole): Promise<PublicUser[]> {
  const sb = getSupabaseServerClient();
  if (sb) {
    let query = sb.from("users").select("*").order("created_at", { ascending: true });
    if (role) query = query.eq("role", role);
    const { data } = await query;
    return ((data as UserRecord[]) ?? []).map(sanitizeUser);
  }
  const state = await loadLocalState();
  const filtered = role ? state.users.filter((u) => u.role === role) : state.users;
  return filtered.map(sanitizeUser);
}

export async function createUser(input: {
  username: string;
  email: string;
  password_hash: string;
  role: UserRole;
  display_name: string;
  team_id?: string | null;
  totp_secret?: string | null;
  totp_enabled?: boolean;
}): Promise<UserRecord> {
  const now = new Date().toISOString();
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("users")
      .insert({
        username: input.username.trim(),
        email: input.email.trim().toLowerCase(),
        password_hash: input.password_hash,
        role: input.role,
        display_name: input.display_name.trim(),
        team_id: input.team_id ?? null,
        totp_secret: input.totp_secret ?? null,
        totp_enabled: Boolean(input.totp_enabled),
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return data as UserRecord;
  }

  const state = await loadLocalState();
  const exists = state.users.some(
    (u) =>
      u.username.toLowerCase() === input.username.trim().toLowerCase() ||
      u.email.toLowerCase() === input.email.trim().toLowerCase()
  );
  if (exists) {
    throw new Error("A user with that username or email already exists.");
  }

  const record: UserRecord = {
    id: crypto.randomUUID(),
    username: input.username.trim(),
    email: input.email.trim().toLowerCase(),
    password_hash: input.password_hash,
    role: input.role,
    display_name: input.display_name.trim(),
    team_id: input.team_id ?? null,
    totp_secret: input.totp_secret ?? null,
    totp_enabled: Boolean(input.totp_enabled),
    failed_login_attempts: 0,
    locked_until: null,
    last_login_at: null,
    last_login_ip: null,
    is_active: true,
    created_at: now,
    updated_at: now,
  };
  state.users.push(record);
  await persistLocalState(state);
  return record;
}

export async function updateUser(
  userId: string,
  patch: Partial<
    Pick<
      UserRecord,
      | "username"
      | "email"
      | "password_hash"
      | "display_name"
      | "role"
      | "team_id"
      | "totp_secret"
      | "totp_enabled"
      | "failed_login_attempts"
      | "locked_until"
      | "last_login_at"
      | "last_login_ip"
      | "is_active"
    >
  >
): Promise<UserRecord | null> {
  const now = new Date().toISOString();
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("users")
      .update({ ...patch, updated_at: now })
      .eq("id", userId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as UserRecord) ?? null;
  }

  const state = await loadLocalState();
  const idx = state.users.findIndex((u) => u.id === userId);
  if (idx === -1) return null;
  state.users[idx] = { ...state.users[idx], ...patch, updated_at: now };
  await persistLocalState(state);
  return state.users[idx];
}

export async function deleteUser(userId: string): Promise<boolean> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { error } = await sb.from("users").delete().eq("id", userId);
    if (!error) {
      emitRealtimeEvent("matches", "controller_removed");
    }
    return !error;
  }
  const state = await loadLocalState();
  const before = state.users.length;
  state.users = state.users.filter((u) => u.id !== userId);
  let unassignedMatch = false;
  const now = new Date().toISOString();
  state.matches = state.matches.map((m) => {
    if (m.controller_user_id === userId) {
      unassignedMatch = true;
      return { ...m, controller_user_id: null, updated_at: now };
    }
    return m;
  });
  await persistLocalState(state);
  if (unassignedMatch) {
    emitRealtimeEvent("matches", "controller_removed");
  }
  return state.users.length < before;
}

export async function recordFailedAccountLogin(user: UserRecord): Promise<{
  attempts: number;
  lockedUntil: string | null;
}> {
  const nextAttempts = (user.failed_login_attempts || 0) + 1;
  const lockedUntil =
    nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS
      ? new Date(Date.now() + ACCOUNT_LOCKOUT_MS).toISOString()
      : null;

  await updateUser(user.id, {
    failed_login_attempts: nextAttempts,
    locked_until: lockedUntil,
  });

  return { attempts: nextAttempts, lockedUntil };
}

export async function resetAccountLoginState(userId: string, ip: string): Promise<void> {
  await updateUser(userId, {
    failed_login_attempts: 0,
    locked_until: null,
    last_login_at: new Date().toISOString(),
    last_login_ip: ip,
  });
}

export async function checkIpRateLimit(
  ip: string,
  endpoint = "login"
): Promise<{ blocked: boolean; retryAfterSeconds: number }> {
  const key = `${endpoint}:${ip}`;
  const now = Date.now();
  const sb = getSupabaseServerClient();

  if (sb) {
    const { data } = await sb.from("rate_limits").select("*").eq("key", key).maybeSingle();
    if (!data) return { blocked: false, retryAfterSeconds: 0 };
    if (data.blocked_until) {
      const diff = new Date(data.blocked_until).getTime() - now;
      if (diff > 0) {
        return { blocked: true, retryAfterSeconds: Math.ceil(diff / 1000) };
      }
    }
    return { blocked: false, retryAfterSeconds: 0 };
  }

  const state = await loadLocalState();
  const rec = state.rate_limits[key];
  if (!rec) return { blocked: false, retryAfterSeconds: 0 };
  if (rec.blocked_until) {
    const diff = new Date(rec.blocked_until).getTime() - now;
    if (diff > 0) {
      return { blocked: true, retryAfterSeconds: Math.ceil(diff / 1000) };
    }
  }
  return { blocked: false, retryAfterSeconds: 0 };
}

export async function recordIpFailure(ip: string, endpoint = "login"): Promise<void> {
  const key = `${endpoint}:${ip}`;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const sb = getSupabaseServerClient();

  if (sb) {
    const { data } = await sb.from("rate_limits").select("*").eq("key", key).maybeSingle();
    const windowExpired =
      !data || now - new Date(data.window_start).getTime() > IP_WINDOW_MS;
    const attempts = windowExpired ? 1 : (data.attempts || 0) + 1;
    const blockedUntil =
      attempts >= IP_MAX_ATTEMPTS
        ? new Date(now + IP_WINDOW_MS).toISOString()
        : null;
    await sb.from("rate_limits").upsert({
      key,
      attempts,
      window_start: windowExpired ? nowIso : data.window_start,
      blocked_until: blockedUntil,
      updated_at: nowIso,
    });
    return;
  }

  const state = await loadLocalState();
  const existing = state.rate_limits[key];
  const windowExpired =
    !existing || now - new Date(existing.window_start).getTime() > IP_WINDOW_MS;
  const attempts = windowExpired ? 1 : existing.attempts + 1;
  state.rate_limits[key] = {
    key,
    attempts,
    window_start: windowExpired ? nowIso : existing.window_start,
    blocked_until:
      attempts >= IP_MAX_ATTEMPTS ? new Date(now + IP_WINDOW_MS).toISOString() : null,
    updated_at: nowIso,
  };
  await persistLocalState(state);
}

export async function clearIpRateLimit(ip: string, endpoint = "login"): Promise<void> {
  const key = `${endpoint}:${ip}`;
  const sb = getSupabaseServerClient();
  if (sb) {
    await sb.from("rate_limits").delete().eq("key", key);
    return;
  }
  const state = await loadLocalState();
  delete state.rate_limits[key];
  await persistLocalState(state);
}

// =============================================================================
// TOURNAMENT CONFIG
// =============================================================================

export async function getTournamentConfig(): Promise<TournamentConfig> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("tournament_config")
      .select("*")
      .eq("id", 1)
      .maybeSingle();
    if (data) return data as TournamentConfig;
  }
  const state = await loadLocalState();
  return state.config;
}

export async function updateTournamentConfig(
  patch: Partial<Omit<TournamentConfig, "id" | "updated_at">>
): Promise<TournamentConfig> {
  const now = new Date().toISOString();
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("tournament_config")
      .update({ ...patch, updated_at: now })
      .eq("id", 1)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    emitRealtimeEvent("config", "updated");
    return data as TournamentConfig;
  }
  const state = await loadLocalState();
  state.config = { ...state.config, ...patch, updated_at: now };
  await persistLocalState(state);
  emitRealtimeEvent("config", "updated");
  return state.config;
}

// =============================================================================
// TEAMS & STANDINGS
// =============================================================================

export async function listTeams(): Promise<TeamRecord[]> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("teams")
      .select("*")
      .order("points", { ascending: false })
      .order("net_run_rate", { ascending: false });
    return ((data as TeamRecord[]) ?? []).map((t) => ({
      ...t,
      net_run_rate: Number(t.net_run_rate || 0),
      coaching_staff: Array.isArray(t.coaching_staff) ? t.coaching_staff : [],
      recent_form: Array.isArray(t.recent_form) ? t.recent_form : [],
    }));
  }
  const state = await loadLocalState();
  return [...state.teams].sort(
    (a, b) => b.points - a.points || b.net_run_rate - a.net_run_rate
  );
}

export async function getTeamById(id: string): Promise<TeamRecord | null> {
  const teams = await listTeams();
  return teams.find((t) => t.id === id) ?? null;
}

export async function createTeam(input: {
  name: string;
  short_code: string;
  logo_url?: string;
  primary_color?: string;
  secondary_color?: string;
  motto?: string;
  principal_name?: string;
  principal_email?: string;
  principal_phone?: string;
  coaching_staff?: CoachingStaffMember[];
  purse_limit?: number;
}): Promise<TeamRecord> {
  const config = await getTournamentConfig();
  const existingTeams = await listTeams();
  if (existingTeams.length >= config.max_teams) {
    throw new Error(
      `Tournament limit reached: maximum ${config.max_teams} teams allowed. Increase Max Teams in Tournament Config first.`
    );
  }

  const purseLimit = input.purse_limit ?? config.default_purse_limit;
  const now = new Date().toISOString();
  const sb = getSupabaseServerClient();

  if (sb) {
    const { data, error } = await sb
      .from("teams")
      .insert({
        name: input.name.trim(),
        short_code: input.short_code.trim().toUpperCase(),
        logo_url: input.logo_url?.trim() || "",
        primary_color: input.primary_color || "#38BDF8",
        secondary_color: input.secondary_color || "#0F172A",
        motto: input.motto || "",
        principal_name: input.principal_name || "",
        principal_email: input.principal_email || "",
        principal_phone: input.principal_phone || "",
        coaching_staff: input.coaching_staff || [],
        purse_limit: purseLimit,
        purse_remaining: purseLimit,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    emitRealtimeEvent("teams", "created", data.id);
    return data as TeamRecord;
  }

  const state = await loadLocalState();
  if (
    state.teams.some(
      (t) =>
        t.name.toLowerCase() === input.name.trim().toLowerCase() ||
        t.short_code.toUpperCase() === input.short_code.trim().toUpperCase()
    )
  ) {
    throw new Error("A team with that name or short code already exists.");
  }

  const team: TeamRecord = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    short_code: input.short_code.trim().toUpperCase(),
    logo_url: input.logo_url?.trim() || "",
    primary_color: input.primary_color || "#38BDF8",
    secondary_color: input.secondary_color || "#0F172A",
    motto: input.motto || "",
    principal_name: input.principal_name || "",
    principal_email: input.principal_email || "",
    principal_phone: input.principal_phone || "",
    coaching_staff: input.coaching_staff || [],
    max_squad_size: DEFAULT_MAX_SQUAD_SIZE,
    purse_limit: purseLimit,
    purse_remaining: purseLimit,
    matches_played: 0,
    matches_won: 0,
    matches_lost: 0,
    matches_tied: 0,
    points: 0,
    net_run_rate: 0,
    runs_scored: 0,
    overs_faced_balls: 0,
    runs_conceded: 0,
    overs_bowled_balls: 0,
    recent_form: [],
    created_at: now,
    updated_at: now,
  };
  state.teams.push(team);
  await persistLocalState(state);
  emitRealtimeEvent("teams", "created", team.id);
  return team;
}

export async function updateTeam(
  teamId: string,
  patch: Partial<TeamRecord>
): Promise<TeamRecord | null> {
  const now = new Date().toISOString();
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("teams")
      .update({ ...patch, updated_at: now })
      .eq("id", teamId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    emitRealtimeEvent("teams", "updated", teamId);
    return (data as TeamRecord) ?? null;
  }
  const state = await loadLocalState();
  const idx = state.teams.findIndex((t) => t.id === teamId);
  if (idx === -1) return null;
  state.teams[idx] = { ...state.teams[idx], ...patch, updated_at: now };
  await persistLocalState(state);
  emitRealtimeEvent("teams", "updated", teamId);
  return state.teams[idx];
}

export interface TeamPurgeSummary {
  deleted: boolean;
  usersDeleted: number;
  playersDeleted: number;
  matchesDeleted: number;
  ballsDeleted: number;
  bidsDeleted: number;
}

async function removeUploadedPhotoFile(photoUrl?: string | null): Promise<void> {
  if (!photoUrl) return;
  const localBuckets: Array<{ prefix: string; dir: string; kvPrefix: string }> = [
    { prefix: "/m/p/", dir: "player-photos", kvPrefix: "p:" },
    { prefix: "/m/t/", dir: "team-logos", kvPrefix: "t:" },
    { prefix: "/_m/p/", dir: "player-photos", kvPrefix: "p:" },
    { prefix: "/_m/t/", dir: "team-logos", kvPrefix: "t:" },
    { prefix: "/api/uploads/player-photo/", dir: "player-photos", kvPrefix: "p:" },
    { prefix: "/api/uploads/team-logo/", dir: "team-logos", kvPrefix: "t:" },
  ];
  for (const b of localBuckets) {
    if (photoUrl.startsWith(b.prefix)) {
      const fileName = photoUrl.slice(b.prefix.length);
      if (/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(fileName)) {
        const cfEnv = await getCloudflareEnv();
        if (cfEnv?.MEDIA_KV) {
          try {
            await cfEnv.MEDIA_KV.delete(`${b.kvPrefix}${fileName}`);
          } catch {
            // Ignore KV delete errors
          }
          return;
        }
        const filePath = path.join(
          process.cwd(),
          ".local-data",
          "uploads",
          b.dir,
          fileName
        );
        try {
          await fs.unlink(filePath);
        } catch {
          // Ignore if file already removed
        }
      }
      return;
    }
  }

  const sb = getSupabaseServerClient();
  if (sb) {
    for (const bucket of ["player-photos", "team-logos"] as const) {
      const marker = `/storage/v1/object/public/${bucket}/`;
      if (photoUrl.includes(marker)) {
        const storagePath = photoUrl.split(marker)[1];
        if (storagePath) {
          try {
            await sb.storage.from(bucket).remove([storagePath]);
          } catch {
            // Ignore storage cleanup errors
          }
        }
        return;
      }
    }
  }
}

export async function deleteTeam(teamId: string): Promise<TeamPurgeSummary> {
  const sb = getSupabaseServerClient();
  if (sb) {
    // 1. Collect team logo, players & matches so we erase all linked records and files
    const [{ data: teamRow }, { data: teamPlayers }, { data: teamMatches }, { data: teamUsers }, { data: teamBids }] =
      await Promise.all([
        sb.from("teams").select("logo_url").eq("id", teamId).maybeSingle(),
        sb.from("players").select("id, photo_url").eq("team_id", teamId),
        sb
          .from("matches")
          .select("id")
          .or(`team_a_id.eq.${teamId},team_b_id.eq.${teamId}`),
        sb.from("users").select("id").eq("team_id", teamId),
        sb.from("auction_bids").select("id, player_id").eq("team_id", teamId),
      ]);

    const playerIds = (teamPlayers ?? []).map((p) => p.id as string);
    const matchIds = (teamMatches ?? []).map((m) => m.id as string);

    // 2. Delete uploaded team logo & player photos
    await Promise.all([
      removeUploadedPhotoFile((teamRow as { logo_url?: string | null } | null)?.logo_url),
      ...(teamPlayers ?? []).map((p) =>
        removeUploadedPhotoFile((p as { photo_url?: string | null }).photo_url)
      ),
    ]);

    // 3. Clear active_auction_player_id if pointing at one of this team's players
    const config = await getTournamentConfig();
    if (
      config.active_auction_player_id &&
      playerIds.includes(config.active_auction_player_id)
    ) {
      await updateTournamentConfig({ active_auction_player_id: null });
    }

    // 4. Delete ball_by_ball_events for team or team matches
    let ballsDeleted = 0;
    if (matchIds.length > 0) {
      const { data: delMatchBalls } = await sb
        .from("ball_by_ball_events")
        .delete()
        .in("match_id", matchIds)
        .select("id");
      ballsDeleted += (delMatchBalls ?? []).length;
    }
    const { data: delTeamBalls } = await sb
      .from("ball_by_ball_events")
      .delete()
      .or(`batting_team_id.eq.${teamId},bowling_team_id.eq.${teamId}`)
      .select("id");
    ballsDeleted += (delTeamBalls ?? []).length;

    // 5. Delete auction_bids placed by team OR for team's players
    let bidsDeleted = 0;
    const { data: delTeamBids } = await sb
      .from("auction_bids")
      .delete()
      .eq("team_id", teamId)
      .select("id");
    bidsDeleted += (delTeamBids ?? []).length;
    if (playerIds.length > 0) {
      const { data: delPlayerBids } = await sb
        .from("auction_bids")
        .delete()
        .in("player_id", playerIds)
        .select("id");
      bidsDeleted += (delPlayerBids ?? []).length;
    }

    // 6. Delete matches, players, users, and finally the team itself
    if (matchIds.length > 0) {
      await sb.from("matches").delete().in("id", matchIds);
    }
    if (playerIds.length > 0) {
      await sb.from("players").delete().in("id", playerIds);
    }
    await sb.from("users").delete().eq("team_id", teamId);

    const { error } = await sb.from("teams").delete().eq("id", teamId);
    if (error) {
      return {
        deleted: false,
        usersDeleted: 0,
        playersDeleted: 0,
        matchesDeleted: 0,
        ballsDeleted: 0,
        bidsDeleted: 0,
      };
    }

    // 7. Reconcile any remaining active auction bids whose highest bidder was this deleted team (batched .in() query — zero N+1)
    const affectedOtherPlayerIds = Array.from(
      new Set(
        (teamBids ?? [])
          .map((b) => b.player_id as string)
          .filter((pid) => !playerIds.includes(pid))
      )
    );
    if (affectedOtherPlayerIds.length > 0) {
      const { data: batchedBids } = await sb
        .from("auction_bids")
        .select("*")
        .in("player_id", affectedOtherPlayerIds)
        .in("status", ["ACTIVE", "OUTBID"])
        .order("bid_amount", { ascending: false })
        .order("created_at", { ascending: false });

      const bidsByPlayer = new Map<string, AuctionBidRecord[]>();
      for (const b of (batchedBids as AuctionBidRecord[]) ?? []) {
        const list = bidsByPlayer.get(b.player_id) ?? [];
        list.push(b);
        bidsByPlayer.set(b.player_id, list);
      }

      const bidsToPromote: string[] = [];
      const nowIso = new Date().toISOString();
      const playerUpdates: Array<PromiseLike<unknown>> = [];

      for (const pid of affectedOtherPlayerIds) {
        const valid = bidsByPlayer.get(pid) ?? [];
        if (valid.length > 0 && !valid.some((b) => b.status === "ACTIVE")) {
          bidsToPromote.push(valid[0].id);
        }
        playerUpdates.push(
          sb
            .from("players")
            .update({ bid_count: valid.length, updated_at: nowIso })
            .eq("id", pid)
        );
      }

      if (bidsToPromote.length > 0) {
        await sb
          .from("auction_bids")
          .update({ status: "ACTIVE" })
          .in("id", bidsToPromote);
      }
      await Promise.all(playerUpdates);
    }

    await recalculateStandings();
    emitRealtimeEvent("teams", "deleted", teamId);
    emitRealtimeEvent("players", "deleted", teamId);
    emitRealtimeEvent("matches", "deleted", teamId);
    emitRealtimeEvent("auction", "updated", teamId);

    return {
      deleted: true,
      usersDeleted: (teamUsers ?? []).length,
      playersDeleted: playerIds.length,
      matchesDeleted: matchIds.length,
      ballsDeleted,
      bidsDeleted,
    };
  }

  // Local JSON fallback: full atomic cascading purge of every team-linked record
  const state = await loadLocalState();
  const teamToDelete = state.teams.find((t) => t.id === teamId);
  if (!teamToDelete) {
    return {
      deleted: false,
      usersDeleted: 0,
      playersDeleted: 0,
      matchesDeleted: 0,
      ballsDeleted: 0,
      bidsDeleted: 0,
    };
  }

  const teamPlayers = state.players.filter((p) => p.team_id === teamId);
  const removedPlayerIds = new Set(teamPlayers.map((p) => p.id));
  const removedMatchIds = new Set(
    state.matches
      .filter((m) => m.team_a_id === teamId || m.team_b_id === teamId)
      .map((m) => m.id)
  );

  // Remove uploaded local team logo & player photo files
  await Promise.all([
    removeUploadedPhotoFile(teamToDelete.logo_url),
    ...teamPlayers.map((p) => removeUploadedPhotoFile(p.photo_url)),
  ]);

  const usersBefore = state.users.length;
  const playersBefore = state.players.length;
  const matchesBefore = state.matches.length;
  const ballsBefore = state.ball_by_ball_events.length;
  const bidsBefore = state.auction_bids.length;

  // Track other players whose bids were affected by removing this team's bids
  const affectedOtherPlayerIds = new Set(
    state.auction_bids
      .filter((b) => b.team_id === teamId && !removedPlayerIds.has(b.player_id))
      .map((b) => b.player_id)
  );

  // Erase team, team logins, team players, team matches, team ball events, and team/player auction bids
  state.teams = state.teams.filter((t) => t.id !== teamId);
  state.users = state.users.filter((u) => u.team_id !== teamId);
  state.players = state.players.filter((p) => p.team_id !== teamId);
  state.matches = state.matches.filter((m) => !removedMatchIds.has(m.id));
  state.ball_by_ball_events = state.ball_by_ball_events.filter(
    (b) =>
      !removedMatchIds.has(b.match_id) &&
      b.batting_team_id !== teamId &&
      b.bowling_team_id !== teamId &&
      (!b.striker_id || !removedPlayerIds.has(b.striker_id)) &&
      (!b.bowler_id || !removedPlayerIds.has(b.bowler_id))
  );
  state.auction_bids = state.auction_bids.filter(
    (b) => b.team_id !== teamId && !removedPlayerIds.has(b.player_id)
  );

  // Clear active auction player if it belonged to the deleted team
  if (
    state.config.active_auction_player_id &&
    removedPlayerIds.has(state.config.active_auction_player_id)
  ) {
    state.config.active_auction_player_id = null;
  }

  // Reconcile remaining bids on other players if the deleted team held the ACTIVE bid
  const now = new Date().toISOString();
  for (const pid of affectedOtherPlayerIds) {
    const valid = state.auction_bids
      .filter(
        (b) =>
          b.player_id === pid &&
          (b.status === "ACTIVE" || b.status === "OUTBID")
      )
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    if (valid.length > 0 && !valid.some((b) => b.status === "ACTIVE")) {
      const promoteId = valid[0].id;
      state.auction_bids = state.auction_bids.map((b) =>
        b.id === promoteId ? { ...b, status: "ACTIVE" } : b
      );
    }
    state.players = state.players.map((p) =>
      p.id === pid ? { ...p, bid_count: valid.length, updated_at: now } : p
    );
  }

  // Clear any dangling references to deleted team/players on remaining matches
  state.matches = state.matches.map((m) => ({
    ...m,
    toss_winner_team_id:
      m.toss_winner_team_id === teamId ? null : m.toss_winner_team_id,
    winner_team_id: m.winner_team_id === teamId ? null : m.winner_team_id,
    striker_player_id:
      m.striker_player_id && removedPlayerIds.has(m.striker_player_id)
        ? null
        : m.striker_player_id,
    non_striker_player_id:
      m.non_striker_player_id && removedPlayerIds.has(m.non_striker_player_id)
        ? null
        : m.non_striker_player_id,
    current_bowler_id:
      m.current_bowler_id && removedPlayerIds.has(m.current_bowler_id)
        ? null
        : m.current_bowler_id,
    player_of_match_id:
      m.player_of_match_id && removedPlayerIds.has(m.player_of_match_id)
        ? null
        : m.player_of_match_id,
  }));

  await persistLocalState(state);
  await recalculateStandings();

  emitRealtimeEvent("teams", "deleted", teamId);
  emitRealtimeEvent("players", "deleted", teamId);
  emitRealtimeEvent("matches", "deleted", teamId);
  emitRealtimeEvent("auction", "updated", teamId);

  return {
    deleted: true,
    usersDeleted: usersBefore - state.users.length,
    playersDeleted: playersBefore - state.players.length,
    matchesDeleted: matchesBefore - state.matches.length,
    ballsDeleted: ballsBefore - state.ball_by_ball_events.length,
    bidsDeleted: bidsBefore - state.auction_bids.length,
  };
}

export function applyComputedTeamStandings(
  teams: TeamRecord[],
  matches: MatchRecord[],
  config: Pick<TournamentConfig, "points_per_win" | "points_per_tie">
): TeamRecord[] {
  const completed = matches
    .filter((m) => m.status === "COMPLETED")
    .sort(
      (a, b) =>
        new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime()
    );

  const statsMap = new Map<
    string,
    {
      played: number;
      won: number;
      lost: number;
      tied: number;
      points: number;
      runsScored: number;
      ballsFaced: number;
      runsConceded: number;
      ballsBowled: number;
      form: string[];
    }
  >();

  for (const t of teams) {
    statsMap.set(t.id, {
      played: 0,
      won: 0,
      lost: 0,
      tied: 0,
      points: 0,
      runsScored: 0,
      ballsFaced: 0,
      runsConceded: 0,
      ballsBowled: 0,
      form: [],
    });
  }

  for (const m of completed) {
    const sA = statsMap.get(m.team_a_id);
    const sB = statsMap.get(m.team_b_id);
    if (!sA || !sB) continue;

    sA.played += 1;
    sB.played += 1;

    if (m.winner_team_id === m.team_a_id) {
      sA.won += 1;
      sA.points += config.points_per_win;
      sA.form.push("W");
      sB.lost += 1;
      sB.form.push("L");
    } else if (m.winner_team_id === m.team_b_id) {
      sB.won += 1;
      sB.points += config.points_per_win;
      sB.form.push("W");
      sA.lost += 1;
      sA.form.push("L");
    } else {
      sA.tied += 1;
      sB.tied += 1;
      sA.points += config.points_per_tie;
      sB.points += config.points_per_tie;
      sA.form.push("T");
      sB.form.push("T");
    }

    const fullBalls = m.overs_limit * 6;
    const inn1Balls =
      m.innings1_wickets >= 10
        ? fullBalls
        : Math.max(1, m.innings1_balls || fullBalls);
    const inn2Balls =
      m.innings2_wickets >= 10
        ? fullBalls
        : Math.max(1, m.innings2_balls || fullBalls);

    if (m.innings1_team_id && m.innings2_team_id) {
      const s1 = statsMap.get(m.innings1_team_id);
      const s2 = statsMap.get(m.innings2_team_id);
      if (s1 && s2) {
        s1.runsScored += m.innings1_runs;
        s1.ballsFaced += inn1Balls;
        s1.runsConceded += m.innings2_runs;
        s1.ballsBowled += inn2Balls;

        s2.runsScored += m.innings2_runs;
        s2.ballsFaced += inn2Balls;
        s2.runsConceded += m.innings1_runs;
        s2.ballsBowled += inn1Balls;
      }
    }
  }

  return teams
    .map((t) => {
      const s = statsMap.get(t.id);
      if (!s) return t;
      const nrr = calculateNetRunRate(
        s.runsScored,
        s.ballsFaced,
        s.runsConceded,
        s.ballsBowled
      );
      return {
        ...t,
        matches_played: s.played,
        matches_won: s.won,
        matches_lost: s.lost,
        matches_tied: s.tied,
        points: s.points,
        net_run_rate: nrr,
        runs_scored: s.runsScored,
        overs_faced_balls: s.ballsFaced,
        runs_conceded: s.runsConceded,
        overs_bowled_balls: s.ballsBowled,
        recent_form: s.form.slice(-5),
      };
    })
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.net_run_rate !== a.net_run_rate) {
        return b.net_run_rate - a.net_run_rate;
      }
      if (b.matches_won !== a.matches_won) return b.matches_won - a.matches_won;
      return a.name.localeCompare(b.name);
    });
}

export async function recalculateStandings(): Promise<void> {
  const [config, teams, matches] = await Promise.all([
    getTournamentConfig(),
    listTeams(),
    listMatches(),
  ]);

  const computedTeams = applyComputedTeamStandings(teams, matches, config);
  const computedMap = new Map(computedTeams.map((t) => [t.id, t]));

  const sb = getSupabaseServerClient();
  const nowIso = new Date().toISOString();
  if (sb) {
    // Batch all team standing updates in parallel (eliminating sequential N+1 updates)
    await Promise.all(
      computedTeams.map((t) =>
        sb
          .from("teams")
          .update({
            matches_played: t.matches_played,
            matches_won: t.matches_won,
            matches_lost: t.matches_lost,
            matches_tied: t.matches_tied,
            points: t.points,
            net_run_rate: t.net_run_rate,
            runs_scored: t.runs_scored,
            overs_faced_balls: t.overs_faced_balls,
            runs_conceded: t.runs_conceded,
            overs_bowled_balls: t.overs_bowled_balls,
            recent_form: t.recent_form,
            updated_at: nowIso,
          })
          .eq("id", t.id)
      )
    );
    emitRealtimeEvent("teams", "standings_recalculated");
    return;
  }

  // Local fallback: single atomic write instead of N disk writes
  const state = await loadLocalState();
  state.teams = state.teams.map((t) => {
    const next = computedMap.get(t.id);
    if (!next) return t;
    return {
      ...next,
      updated_at: nowIso,
    };
  });
  await persistLocalState(state);
  emitRealtimeEvent("teams", "standings_recalculated");
}

// =============================================================================
// PLAYERS
// =============================================================================

export async function listPlayers(teamId?: string): Promise<PlayerRecord[]> {
  const sb = getSupabaseServerClient();
  if (sb) {
    let query = sb
      .from("players")
      .select("*")
      .order("mvp_points", { ascending: false });
    if (teamId) query = query.eq("team_id", teamId);
    const { data } = await query;
    return ((data as PlayerRecord[]) ?? []).map((p) => ({
      ...p,
      mvp_points: Number(p.mvp_points || 0),
    }));
  }
  const state = await loadLocalState();
  const list = teamId
    ? state.players.filter((p) => p.team_id === teamId)
    : state.players;
  return [...list].sort((a, b) => b.mvp_points - a.mvp_points);
}

export async function getPlayerById(id: string): Promise<PlayerRecord | null> {
  const players = await listPlayers();
  return players.find((p) => p.id === id) ?? null;
}

export class DuplicatePlayerRegistrationError extends Error {
  readonly code = "DUPLICATE_REGISTRATION";
  readonly existingPlayer: PlayerRecord;
  readonly registrationId: string;
  readonly referenceId: string;

  constructor(existingPlayer: PlayerRecord) {
    const registrationId = existingPlayer.id.slice(0, 8).toUpperCase();
    const referenceId = `REG-${registrationId}`;
    super(`You already have an active auction registration (${referenceId}).`);
    this.name = "DuplicatePlayerRegistrationError";
    this.existingPlayer = existingPlayer;
    this.registrationId = registrationId;
    this.referenceId = referenceId;
  }
}

export async function findActivePlayerRegistrationByUser(
  userId: string
): Promise<PlayerRecord | null> {
  if (!userId) return null;
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("players")
      .select("*")
      .eq("registered_by_user_id", userId)
      .neq("registration_status", "REJECTED")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    return (data as PlayerRecord) ?? null;
  }
  const state = await loadLocalState();
  return (
    state.players.find(
      (p) =>
        p.registered_by_user_id === userId &&
        p.registration_status !== "REJECTED"
    ) ?? null
  );
}

export async function createPlayer(input: {
  name: string;
  photo_url?: string;
  age?: number | null;
  date_of_birth?: string | null;
  contact_phone?: string;
  contact_email?: string;
  registered_by_user_id?: string | null;
  team_id?: string | null;
  role: PlayerRole;
  jersey_number?: number | null;
  nationality?: string;
  batting_style?: string;
  bowling_style?: string;
  stats_summary?: string;
  registration_status?: PlayerRecord["registration_status"];
  base_price?: number;
  auction_price?: number;
  auction_status?: PlayerRecord["auction_status"];
  is_captain?: boolean;
  is_playing_xi?: boolean;
}): Promise<PlayerRecord> {
  const now = new Date().toISOString();
  const registrationStatus = input.registration_status || "APPROVED";
  const auctionStatus =
    input.auction_status || (input.team_id ? "SOLD" : "POOL");

  if (input.registered_by_user_id && registrationStatus !== "REJECTED") {
    const existing = await findActivePlayerRegistrationByUser(
      input.registered_by_user_id
    );
    if (existing) {
      throw new DuplicatePlayerRegistrationError(existing);
    }
  }

  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("players")
      .insert({
        name: input.name.trim(),
        photo_url: input.photo_url?.trim() || "",
        age: input.age ?? null,
        date_of_birth: input.date_of_birth || null,
        contact_phone: input.contact_phone?.trim() || "",
        contact_email: input.contact_email?.trim() || "",
        registered_by_user_id: input.registered_by_user_id ?? null,
        team_id: input.team_id ?? null,
        role: input.role,
        jersey_number: input.jersey_number ?? null,
        nationality: input.nationality || "India",
        batting_style: input.batting_style || "Right-Hand Bat",
        bowling_style: input.bowling_style || "None",
        stats_summary: input.stats_summary?.trim() || "",
        registration_status: registrationStatus,
        base_price: input.base_price ?? 200000,
        sold_price: input.auction_price ?? 0,
        auction_price: input.auction_price ?? 0,
        bid_count: 0,
        auction_status: auctionStatus,
        is_captain: Boolean(input.is_captain),
        is_playing_xi: input.is_playing_xi ?? Boolean(input.team_id),
      })
      .select("*")
      .single();
    if (error) {
      if (
        input.registered_by_user_id &&
        (error.code === "23505" ||
          error.message.includes("uq_players_one_active_registration_per_user"))
      ) {
        const existing = await findActivePlayerRegistrationByUser(
          input.registered_by_user_id
        );
        if (existing) {
          throw new DuplicatePlayerRegistrationError(existing);
        }
      }
      throw new Error(error.message);
    }
    emitRealtimeEvent("players", "created", data.id);
    return data as PlayerRecord;
  }

  const state = await loadLocalState();
  const player: PlayerRecord = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    photo_url: input.photo_url?.trim() || "",
    age: input.age ?? null,
    date_of_birth: input.date_of_birth || null,
    contact_phone: input.contact_phone?.trim() || "",
    contact_email: input.contact_email?.trim() || "",
    registered_by_user_id: input.registered_by_user_id ?? null,
    team_id: input.team_id ?? null,
    role: input.role,
    jersey_number: input.jersey_number ?? null,
    nationality: input.nationality || "India",
    batting_style: input.batting_style || "Right-Hand Bat",
    bowling_style: input.bowling_style || "None",
    stats_summary: input.stats_summary?.trim() || "",
    registration_status: registrationStatus,
    base_price: input.base_price ?? 200000,
    sold_price: input.auction_price ?? 0,
    auction_price: input.auction_price ?? 0,
    bid_count: 0,
    auction_status: auctionStatus,
    is_captain: Boolean(input.is_captain),
    is_playing_xi: input.is_playing_xi ?? Boolean(input.team_id),
    matches_played: 0,
    runs_scored: 0,
    balls_faced: 0,
    fours: 0,
    sixes: 0,
    highest_score: 0,
    wickets_taken: 0,
    overs_bowled_balls: 0,
    runs_conceded: 0,
    best_bowling: "0/0",
    catches: 0,
    mvp_points: 0,
    created_at: now,
    updated_at: now,
  };
  state.players.push(player);
  await persistLocalState(state);
  emitRealtimeEvent("players", "created", player.id);
  return player;
}

export async function updatePlayer(
  playerId: string,
  patch: Partial<PlayerRecord>
): Promise<PlayerRecord | null> {
  const now = new Date().toISOString();
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("players")
      .update({ ...patch, updated_at: now })
      .eq("id", playerId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    emitRealtimeEvent("players", "updated", playerId);
    return (data as PlayerRecord) ?? null;
  }
  const state = await loadLocalState();
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return null;
  state.players[idx] = { ...state.players[idx], ...patch, updated_at: now };
  await persistLocalState(state);
  emitRealtimeEvent("players", "updated", playerId);
  return state.players[idx];
}

export async function resolveDuplicateJerseyNumber(input: {
  teamId: string;
  playerId: string;
  oldNumber: number | null;
  newNumber: number;
  changedBy: string;
  reason: string;
}): Promise<{ player: PlayerRecord; audit: JerseyNumberChangeRecord }> {
  const now = new Date().toISOString();
  const audit: JerseyNumberChangeRecord = {
    id: crypto.randomUUID(),
    team_id: input.teamId,
    player_id: input.playerId,
    old_number: input.oldNumber,
    new_number: input.newNumber,
    changed_by: input.changedBy,
    reason: input.reason,
    created_at: now,
  };

  const sb = getSupabaseServerClient();
  if (sb) {
    const { data: updated, error: updateErr } = await sb
      .from("players")
      .update({ jersey_number: input.newNumber, updated_at: now })
      .eq("id", input.playerId)
      .eq("team_id", input.teamId)
      .select("*")
      .single();

    if (updateErr || !updated) {
      throw new Error(
        updateErr?.message || "Failed to update player jersey number."
      );
    }

    // Best-effort audit log insert (table created via migration)
    const { error: auditErr } = await sb
      .from("jersey_number_changes")
      .insert(audit);
    if (auditErr) {
      // Do not fail the resolved jersey save if audit table is pending migration;
      // surface cleanly in server logs only
      console.warn("[jersey_number_changes] Audit insert note:", auditErr.message);
    }

    emitRealtimeEvent("players", "jersey_resolved", input.playerId);
    return { player: updated as PlayerRecord, audit };
  }

  const state = await loadLocalState();
  const idx = state.players.findIndex(
    (p) => p.id === input.playerId && p.team_id === input.teamId
  );
  if (idx === -1) throw new Error("Player not found on team.");

  state.players[idx] = {
    ...state.players[idx],
    jersey_number: input.newNumber,
    updated_at: now,
  };
  if (!state.jersey_number_changes) {
    state.jersey_number_changes = [];
  }
  state.jersey_number_changes.unshift(audit);
  await persistLocalState(state);
  emitRealtimeEvent("players", "jersey_resolved", input.playerId);
  return { player: state.players[idx], audit };
}

export async function removePlayerFromTeam(
  playerId: string,
  options?: { refundPurse?: boolean }
): Promise<{
  player: PlayerRecord;
  previousTeamId: string | null;
  team: TeamRecord | null;
  refundedAmount: number;
} | null> {
  const refundPurse = options?.refundPurse !== false;
  const now = new Date().toISOString();
  const sb = getSupabaseServerClient();

  if (sb) {
    const { data: existingData, error: fetchErr } = await sb
      .from("players")
      .select("*")
      .eq("id", playerId)
      .maybeSingle();
    if (fetchErr) throw new Error(fetchErr.message);
    if (!existingData) return null;

    const existing = existingData as PlayerRecord;
    const previousTeamId = existing.team_id;
    let updatedTeam: TeamRecord | null = null;
    let refundedAmount = 0;

    if (previousTeamId && refundPurse) {
      const { data: teamData } = await sb
        .from("teams")
        .select("*")
        .eq("id", previousTeamId)
        .maybeSingle();
      if (teamData) {
        const team = teamData as TeamRecord;
        const paid = Math.max(0, existing.sold_price || existing.auction_price || 0);
        const nextPurse = Math.min(team.purse_limit, team.purse_remaining + paid);
        refundedAmount = Math.max(0, nextPurse - team.purse_remaining);
        if (refundedAmount > 0) {
          const { data: savedTeam } = await sb
            .from("teams")
            .update({ purse_remaining: nextPurse, updated_at: now })
            .eq("id", previousTeamId)
            .select("*")
            .maybeSingle();
          updatedTeam = (savedTeam as TeamRecord) ?? team;
        } else {
          updatedTeam = team;
        }
      }
    }

    const { data: updatedPlayerData, error: updateErr } = await sb
      .from("players")
      .update({
        team_id: null,
        sold_price: 0,
        auction_price: 0,
        bid_count: 0,
        auction_status: "UPCOMING",
        is_captain: false,
        is_playing_xi: false,
        updated_at: now,
      })
      .eq("id", playerId)
      .select("*")
      .single();
    if (updateErr) throw new Error(updateErr.message);

    // Clear player from any non-completed match crease/bowler pointers
    await sb
      .from("matches")
      .update({ striker_player_id: null, updated_at: now })
      .eq("striker_player_id", playerId)
      .neq("status", "COMPLETED");
    await sb
      .from("matches")
      .update({ non_striker_player_id: null, updated_at: now })
      .eq("non_striker_player_id", playerId)
      .neq("status", "COMPLETED");
    await sb
      .from("matches")
      .update({ current_bowler_id: null, updated_at: now })
      .eq("current_bowler_id", playerId)
      .neq("status", "COMPLETED");

    emitRealtimeEvent("players", "released", playerId);
    if (previousTeamId) {
      emitRealtimeEvent("teams", "updated", previousTeamId);
    }
    return {
      player: updatedPlayerData as PlayerRecord,
      previousTeamId,
      team: updatedTeam,
      refundedAmount,
    };
  }

  const state = await loadLocalState();
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return null;

  const existing = state.players[idx];
  const previousTeamId = existing.team_id;
  let updatedTeam: TeamRecord | null = null;
  let refundedAmount = 0;

  if (previousTeamId) {
    const teamIdx = state.teams.findIndex((t) => t.id === previousTeamId);
    if (teamIdx !== -1) {
      const team = state.teams[teamIdx];
      if (refundPurse) {
        const paid = Math.max(0, existing.sold_price || existing.auction_price || 0);
        const nextPurse = Math.min(team.purse_limit, team.purse_remaining + paid);
        refundedAmount = Math.max(0, nextPurse - team.purse_remaining);
        if (refundedAmount > 0) {
          state.teams[teamIdx] = {
            ...team,
            purse_remaining: nextPurse,
            updated_at: now,
          };
        }
      }
      updatedTeam = state.teams[teamIdx];
    }
  }

  const updatedPlayer: PlayerRecord = {
    ...existing,
    team_id: null,
    sold_price: 0,
    auction_price: 0,
    bid_count: 0,
    auction_status: "UPCOMING",
    is_captain: false,
    is_playing_xi: false,
    updated_at: now,
  };
  state.players[idx] = updatedPlayer;

  // Clear player from any non-completed match crease/bowler pointers
  state.matches = state.matches.map((m) => {
    if (m.status === "COMPLETED") return m;
    if (
      m.striker_player_id !== playerId &&
      m.non_striker_player_id !== playerId &&
      m.current_bowler_id !== playerId
    ) {
      return m;
    }
    return {
      ...m,
      striker_player_id: m.striker_player_id === playerId ? null : m.striker_player_id,
      non_striker_player_id:
        m.non_striker_player_id === playerId ? null : m.non_striker_player_id,
      current_bowler_id: m.current_bowler_id === playerId ? null : m.current_bowler_id,
      updated_at: now,
    };
  });

  await persistLocalState(state);
  emitRealtimeEvent("players", "released", playerId);
  if (previousTeamId) {
    emitRealtimeEvent("teams", "updated", previousTeamId);
  }
  return {
    player: updatedPlayer,
    previousTeamId,
    team: updatedTeam,
    refundedAmount,
  };
}

export async function deletePlayer(playerId: string): Promise<boolean> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data: existing } = await sb
      .from("players")
      .select("team_id")
      .eq("id", playerId)
      .maybeSingle();
    const { error } = await sb.from("players").delete().eq("id", playerId);
    emitRealtimeEvent("players", "deleted", playerId);
    if (existing?.team_id) {
      emitRealtimeEvent("teams", "updated", existing.team_id);
    }
    return !error;
  }
  const state = await loadLocalState();
  const target = state.players.find((p) => p.id === playerId);
  const before = state.players.length;
  state.players = state.players.filter((p) => p.id !== playerId);
  if (state.config.active_auction_player_id === playerId) {
    state.config.active_auction_player_id = null;
  }
  state.auction_bids = state.auction_bids.filter((b) => b.player_id !== playerId);
  await persistLocalState(state);
  emitRealtimeEvent("players", "deleted", playerId);
  if (target?.team_id) {
    emitRealtimeEvent("teams", "updated", target.team_id);
  }
  return state.players.length < before;
}

// =============================================================================
// MATCHES & LIVE SCORING ENGINE
// =============================================================================

export async function listMatches(): Promise<MatchRecord[]> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("matches")
      .select("*")
      .order("match_number", { ascending: true });
    return (data as MatchRecord[]) ?? [];
  }
  const state = await loadLocalState();
  return [...state.matches].sort((a, b) => a.match_number - b.match_number);
}

export async function getMatchById(matchId: string): Promise<MatchRecord | null> {
  const matches = await listMatches();
  return matches.find((m) => m.id === matchId) ?? null;
}

function ballsToOversNumeric(balls: number): number {
  const safeBalls = Math.max(0, Math.floor(balls || 0));
  const fullOvers = Math.floor(safeBalls / 6);
  const rem = safeBalls % 6;
  return Number((fullOvers + rem / 10).toFixed(1));
}

function validateAndSyncMatchScores(match: MatchRecord): MatchRecord {
  if (match.innings1_runs < 0 || match.innings2_runs < 0) {
    throw new Error("Match runs cannot be negative.");
  }
  if (
    match.innings1_wickets < 0 ||
    match.innings1_wickets > 10 ||
    match.innings2_wickets < 0 ||
    match.innings2_wickets > 10
  ) {
    throw new Error("Match wickets must be between 0 and 10.");
  }
  if (match.innings1_balls < 0 || match.innings2_balls < 0) {
    throw new Error("Match balls cannot be negative.");
  }

  const inn1Overs = ballsToOversNumeric(match.innings1_balls);
  const inn2Overs = ballsToOversNumeric(match.innings2_balls);

  let teamARuns = 0;
  let teamAWickets = 0;
  let teamAOvers = 0.0;
  let teamBRuns = 0;
  let teamBWickets = 0;
  let teamBOvers = 0.0;

  if (match.innings1_team_id === match.team_a_id) {
    teamARuns = match.innings1_runs;
    teamAWickets = match.innings1_wickets;
    teamAOvers = inn1Overs;
    teamBRuns = match.innings2_runs;
    teamBWickets = match.innings2_wickets;
    teamBOvers = inn2Overs;
  } else if (match.innings1_team_id === match.team_b_id) {
    teamBRuns = match.innings1_runs;
    teamBWickets = match.innings1_wickets;
    teamBOvers = inn1Overs;
    teamARuns = match.innings2_runs;
    teamAWickets = match.innings2_wickets;
    teamAOvers = inn2Overs;
  }

  return {
    ...match,
    team_a_runs: teamARuns,
    team_a_wickets: teamAWickets,
    team_a_overs: teamAOvers,
    team_b_runs: teamBRuns,
    team_b_wickets: teamBWickets,
    team_b_overs: teamBOvers,
    innings1_overs: inn1Overs,
    innings2_overs: inn2Overs,
  };
}

export async function createMatch(input: {
  title: string;
  venue: string;
  scheduled_at: string;
  overs_limit?: number;
  team_a_id: string;
  team_b_id: string;
  controller_user_id?: string | null;
}): Promise<MatchRecord> {
  if (input.team_a_id === input.team_b_id) {
    throw new Error("Team A and Team B must be different teams.");
  }
  const existing = await listMatches();
  const nextNumber =
    existing.reduce((max, m) => Math.max(max, m.match_number), 0) + 1;
  const config = await getTournamentConfig();
  const now = new Date().toISOString();
  const sb = getSupabaseServerClient();

  if (sb) {
    const { data, error } = await sb
      .from("matches")
      .insert({
        match_number: nextNumber,
        title: input.title.trim(),
        venue: input.venue.trim(),
        scheduled_at: input.scheduled_at,
        overs_limit: input.overs_limit ?? config.overs_per_innings,
        team_a_id: input.team_a_id,
        team_b_id: input.team_b_id,
        team_a_runs: 0,
        team_a_wickets: 0,
        team_a_overs: 0.0,
        team_b_runs: 0,
        team_b_wickets: 0,
        team_b_overs: 0.0,
        innings1_runs: 0,
        innings1_wickets: 0,
        innings1_balls: 0,
        innings1_overs: 0.0,
        innings2_runs: 0,
        innings2_wickets: 0,
        innings2_balls: 0,
        innings2_overs: 0.0,
        controller_user_id: input.controller_user_id ?? null,
        status: "UPCOMING",
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    emitRealtimeEvent("matches", "created", data.id);
    const created = data as MatchRecord;
    try {
      await maybeAutoSendMatchAlert(created.id, "NEXT_MATCH");
    } catch {
      // Never block match creation if webhook fails
    }
    try {
      const [teamA, teamB] = await Promise.all([
        getTeamById(created.team_a_id),
        getTeamById(created.team_b_id),
      ]);
      await fanOutNotificationEvents([
        buildMatchScheduledEvent(created, teamA, teamB),
      ]);
    } catch {
      // Never block match creation on notification fan-out failure
    }
    return created;
  }

  const state = await loadLocalState();
  const match: MatchRecord = validateAndSyncMatchScores({
    id: crypto.randomUUID(),
    match_number: nextNumber,
    title: input.title.trim(),
    venue: input.venue.trim(),
    scheduled_at: input.scheduled_at,
    status: "UPCOMING",
    overs_limit: input.overs_limit ?? config.overs_per_innings,
    team_a_id: input.team_a_id,
    team_b_id: input.team_b_id,
    team_a_runs: 0,
    team_a_wickets: 0,
    team_a_overs: 0.0,
    team_b_runs: 0,
    team_b_wickets: 0,
    team_b_overs: 0.0,
    controller_user_id: input.controller_user_id ?? null,
    toss_winner_team_id: null,
    toss_decision: null,
    current_innings: 1,
    batting_team_id: null,
    bowling_team_id: null,
    innings1_team_id: null,
    innings1_runs: 0,
    innings1_wickets: 0,
    innings1_balls: 0,
    innings1_overs: 0.0,
    innings2_team_id: null,
    innings2_runs: 0,
    innings2_wickets: 0,
    innings2_balls: 0,
    innings2_overs: 0.0,
    target_runs: null,
    striker_player_id: null,
    non_striker_player_id: null,
    current_bowler_id: null,
    winner_team_id: null,
    result_summary: "",
    player_of_match_id: null,
    created_at: now,
    updated_at: now,
  });
  state.matches.push(match);
  await persistLocalState(state);
  emitRealtimeEvent("matches", "created", match.id);
  try {
    await maybeAutoSendMatchAlert(match.id, "NEXT_MATCH");
  } catch {
    // Never block match creation if webhook fails
  }
  try {
    const [teamA, teamB] = await Promise.all([
      getTeamById(match.team_a_id),
      getTeamById(match.team_b_id),
    ]);
    await fanOutNotificationEvents([
      buildMatchScheduledEvent(match, teamA, teamB),
    ]);
  } catch {
    // Never block match creation on notification fan-out failure
  }
  return match;
}

export async function updateMatch(
  matchId: string,
  patch: Partial<MatchRecord>
): Promise<MatchRecord | null> {
  if (
    (patch.innings1_runs !== undefined && patch.innings1_runs < 0) ||
    (patch.innings2_runs !== undefined && patch.innings2_runs < 0) ||
    (patch.team_a_runs !== undefined && patch.team_a_runs < 0) ||
    (patch.team_b_runs !== undefined && patch.team_b_runs < 0)
  ) {
    throw new Error("Match runs cannot be negative.");
  }
  if (
    (patch.innings1_wickets !== undefined &&
      (patch.innings1_wickets < 0 || patch.innings1_wickets > 10)) ||
    (patch.innings2_wickets !== undefined &&
      (patch.innings2_wickets < 0 || patch.innings2_wickets > 10)) ||
    (patch.team_a_wickets !== undefined &&
      (patch.team_a_wickets < 0 || patch.team_a_wickets > 10)) ||
    (patch.team_b_wickets !== undefined &&
      (patch.team_b_wickets < 0 || patch.team_b_wickets > 10))
  ) {
    throw new Error("Match wickets must be between 0 and 10.");
  }

  const now = new Date().toISOString();
  const sb = getSupabaseServerClient();
  if (sb) {
    const sbPatch: Partial<MatchRecord> & { updated_at: string } = {
      ...patch,
      updated_at: now,
    };
    if (patch.innings1_balls !== undefined) {
      sbPatch.innings1_overs = ballsToOversNumeric(patch.innings1_balls);
    }
    if (patch.innings2_balls !== undefined) {
      sbPatch.innings2_overs = ballsToOversNumeric(patch.innings2_balls);
    }
    const { data, error } = await sb
      .from("matches")
      .update(sbPatch)
      .eq("id", matchId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    emitRealtimeEvent("matches", "updated", matchId);
    return (data as MatchRecord) ?? null;
  }

  const state = await loadLocalState();
  const idx = state.matches.findIndex((m) => m.id === matchId);
  if (idx === -1) return null;
  state.matches[idx] = validateAndSyncMatchScores({
    ...state.matches[idx],
    ...patch,
    updated_at: now,
  });
  await persistLocalState(state);
  emitRealtimeEvent("matches", "updated", matchId);
  return state.matches[idx];
}

export async function deleteMatch(matchId: string): Promise<boolean> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { error } = await sb.from("matches").delete().eq("id", matchId);
    emitRealtimeEvent("matches", "deleted", matchId);
    return !error;
  }
  const state = await loadLocalState();
  const before = state.matches.length;
  state.matches = state.matches.filter((m) => m.id !== matchId);
  state.ball_by_ball_events = state.ball_by_ball_events.filter(
    (b) => b.match_id !== matchId
  );
  if (state.player_match_stats && state.player_match_stats.length > 0) {
    const affectedPlayerIds = new Set<string>();
    state.player_match_stats = state.player_match_stats.filter((s) => {
      if (s.match_id === matchId) {
        affectedPlayerIds.add(s.player_id);
        return false;
      }
      return true;
    });
    for (const pid of affectedPlayerIds) {
      recalculateLocalPlayerTournamentRecord(state, pid);
    }
  }
  await persistLocalState(state);
  emitRealtimeEvent("matches", "deleted", matchId);
  return state.matches.length < before;
}

export async function listBallEvents(matchId: string, limit = 300): Promise<BallEventRecord[]> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("ball_by_ball_events")
      .select("*")
      .eq("match_id", matchId)
      .order("sequence_number", { ascending: false })
      .limit(limit);
    return ((data as BallEventRecord[]) ?? []).reverse();
  }
  const state = await loadLocalState();
  return state.ball_by_ball_events
    .filter((b) => b.match_id === matchId)
    .sort((a, b) => a.sequence_number - b.sequence_number)
    .slice(-limit);
}

/**
 * Batched lookup of ball-by-ball events for multiple matches in a single `.in()` query
 * (eliminates N+1 per-match queries on Dashboard and Match Controller endpoints).
 */
export async function listBallEventsByMatchIds(
  matchIds: string[],
  limitPerMatch = 300
): Promise<Record<string, BallEventRecord[]>> {
  const grouped: Record<string, BallEventRecord[]> = {};
  for (const id of matchIds) {
    grouped[id] = [];
  }
  if (matchIds.length === 0) return grouped;

  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("ball_by_ball_events")
      .select("*")
      .in("match_id", matchIds)
      .order("sequence_number", { ascending: true });

    for (const row of (data as BallEventRecord[]) ?? []) {
      const bucket = grouped[row.match_id];
      if (bucket) {
        bucket.push(row);
      }
    }
    for (const id of matchIds) {
      if (grouped[id].length > limitPerMatch) {
        grouped[id] = grouped[id].slice(-limitPerMatch);
      }
    }
    return grouped;
  }

  const state = await loadLocalState();
  const idSet = new Set(matchIds);
  for (const b of state.ball_by_ball_events) {
    if (idSet.has(b.match_id)) {
      grouped[b.match_id].push(b);
    }
  }
  for (const id of matchIds) {
    grouped[id].sort((a, b) => a.sequence_number - b.sequence_number);
    if (grouped[id].length > limitPerMatch) {
      grouped[id] = grouped[id].slice(-limitPerMatch);
    }
  }
  return grouped;
}

export async function recordTossAndTransition(input: {
  matchId: string;
  tossWinnerTeamId: string;
  tossDecision: TossDecision;
  targetStatus: "TOSS" | "LIVE";
  strikerId?: string | null;
  nonStrikerId?: string | null;
  bowlerId?: string | null;
}): Promise<MatchRecord> {
  const match = await getMatchById(input.matchId);
  if (!match) throw new Error("Match not found.");
  if (
    input.tossWinnerTeamId !== match.team_a_id &&
    input.tossWinnerTeamId !== match.team_b_id
  ) {
    throw new Error("Toss winner must be one of the participating teams.");
  }

  const otherTeamId =
    input.tossWinnerTeamId === match.team_a_id ? match.team_b_id : match.team_a_id;
  const battingTeamId =
    input.tossDecision === "BAT" ? input.tossWinnerTeamId : otherTeamId;
  const bowlingTeamId =
    input.tossDecision === "BAT" ? otherTeamId : input.tossWinnerTeamId;

  const [battingPlayers, bowlingPlayers] = await Promise.all([
    listPlayers(battingTeamId),
    listPlayers(bowlingTeamId),
  ]);

  const striker = input.strikerId || battingPlayers[0]?.id || null;
  const nonStriker =
    input.nonStrikerId ||
    battingPlayers.find((p) => p.id !== striker)?.id ||
    null;
  const bowler =
    input.bowlerId ||
    bowlingPlayers.find((p) => p.role === "BOWLER" || p.role === "ALL_ROUNDER")?.id ||
    bowlingPlayers[0]?.id ||
    null;

  const updated = await updateMatch(match.id, {
    status: input.targetStatus,
    toss_winner_team_id: input.tossWinnerTeamId,
    toss_decision: input.tossDecision,
    current_innings: 1,
    batting_team_id: battingTeamId,
    bowling_team_id: bowlingTeamId,
    innings1_team_id: battingTeamId,
    innings2_team_id: bowlingTeamId,
    striker_player_id: striker,
    non_striker_player_id: nonStriker,
    current_bowler_id: bowler,
  });

  if (!updated) throw new Error("Failed to update match toss.");
  try {
    await maybeAutoSendMatchAlert(updated.id, "TOSS_RESULT");
  } catch {
    // Never block toss recording if webhook fails
  }
  try {
    const teams = await listTeams();
    const teamMap = new Map(teams.map((t) => [t.id, t]));
    await fanOutNotificationEvents([
      buildTossNotificationEvent(
        updated,
        teamMap.get(updated.team_a_id),
        teamMap.get(updated.team_b_id),
        updated.toss_winner_team_id
          ? teamMap.get(updated.toss_winner_team_id)
          : null
      ),
    ]);
  } catch {
    // Never block toss recording on notification fan-out failure
  }
  return updated;
}

export class MatchDecidedError extends Error {
  readonly code = "MATCH_DECIDED";
  constructor(
    message = "Scoring is locked because this match is already decided. Undo the last delivery or reopen the match before recording more balls."
  ) {
    super(message);
    this.name = "MatchDecidedError";
  }
}

export async function recordBallDelivery(input: {
  matchId: string;
  runsOffBat: number;
  extraType: ExtraDeliveryType;
  extraRuns?: number;
  isWicket: boolean;
  wicketType?: WicketDismissalType | null;
  nextBatterId?: string | null;
  commentary?: string;
  actorUserId: string;
}): Promise<{ match: MatchRecord; ball: BallEventRecord }> {
  const match = await getMatchById(input.matchId);
  if (!match) throw new Error("Match not found.");
  if (isMatchDecided(match)) {
    throw new MatchDecidedError();
  }
  if (match.status !== "LIVE" && match.status !== "TOSS") {
    throw new Error(`Match must be LIVE to record deliveries (current: ${match.status}).`);
  }

  const battingTeamId = match.batting_team_id || match.team_a_id;
  const bowlingTeamId = match.bowling_team_id || match.team_b_id;
  const isInn1 = match.current_innings === 1;

  const prevRuns = isInn1 ? match.innings1_runs : match.innings2_runs;
  const prevWickets = isInn1 ? match.innings1_wickets : match.innings2_wickets;
  const prevBalls = isInn1 ? match.innings1_balls : match.innings2_balls;

  const legalBall = input.extraType !== "WIDE" && input.extraType !== "NO_BALL";
  const baseExtra =
    input.extraType === "WIDE" || input.extraType === "NO_BALL"
      ? Math.max(1, input.extraRuns ?? 1)
      : input.extraRuns ?? 0;

  const runsOffBat = input.extraType === "WIDE" ? 0 : Math.max(0, input.runsOffBat);
  const totalRunsScoredOnBall = runsOffBat + baseExtra;

  const nextRuns = prevRuns + totalRunsScoredOnBall;
  const nextWickets = Math.min(10, prevWickets + (input.isWicket ? 1 : 0));
  const nextBalls = prevBalls + (legalBall ? 1 : 0);

  const overNumber = Math.floor(prevBalls / 6);
  const ballInOver = legalBall ? (prevBalls % 6) + 1 : prevBalls % 6;

  const existingBalls = await listBallEvents(match.id, 1000);
  const nextSeq =
    existingBalls.reduce((max, b) => Math.max(max, b.sequence_number), 0) + 1;

  // Ensure active playing striker, non-striker, and bowler are always resolved
  let effectiveStrikerId = match.striker_player_id;
  let effectiveNonStrikerId = match.non_striker_player_id;
  let effectiveBowlerId = match.current_bowler_id;

  const dismissedInInnings = new Set(
    existingBalls
      .filter((b) => b.innings_number === match.current_innings && b.is_wicket)
      .map((b) => b.dismissed_player_id || b.striker_id)
      .filter((id): id is string => Boolean(id))
  );

  let battingSquad: PlayerRecord[] | null = null;
  if (!effectiveStrikerId || !effectiveNonStrikerId || (input.isWicket && !input.nextBatterId)) {
    battingSquad = await listPlayers(battingTeamId);
    if (!effectiveStrikerId) {
      effectiveStrikerId =
        battingSquad.find(
          (p) => !dismissedInInnings.has(p.id) && p.id !== effectiveNonStrikerId
        )?.id ||
        battingSquad[0]?.id ||
        null;
    }
    if (!effectiveNonStrikerId) {
      effectiveNonStrikerId =
        battingSquad.find(
          (p) => !dismissedInInnings.has(p.id) && p.id !== effectiveStrikerId
        )?.id || null;
    }
  }
  if (!effectiveBowlerId) {
    const bowlingSquad = await listPlayers(bowlingTeamId);
    effectiveBowlerId =
      bowlingSquad.find(
        (p) => p.role === "BOWLER" || p.role === "ALL_ROUNDER"
      )?.id ||
      bowlingSquad[0]?.id ||
      null;
  }

  const [striker, bowler] = await Promise.all([
    effectiveStrikerId ? getPlayerById(effectiveStrikerId) : null,
    effectiveBowlerId ? getPlayerById(effectiveBowlerId) : null,
  ]);

  const overLabel = `${overNumber}.${ballInOver}`;
  const autoCommentary =
    input.commentary?.trim() ||
    buildCommentary({
      overLabel,
      strikerName: striker?.name || "Batter",
      bowlerName: bowler?.name || "Bowler",
      runsOffBat,
      extraType: input.extraType,
      extraRuns: baseExtra,
      isWicket: input.isWicket,
      wicketType: input.wicketType || null,
    });

  const now = new Date().toISOString();
  const ballRecord: BallEventRecord = {
    id: crypto.randomUUID(),
    match_id: match.id,
    innings_number: match.current_innings,
    sequence_number: nextSeq,
    over_number: overNumber,
    ball_in_over: ballInOver,
    legal_ball: legalBall,
    batting_team_id: battingTeamId,
    bowling_team_id: bowlingTeamId,
    striker_id: effectiveStrikerId,
    non_striker_id: effectiveNonStrikerId,
    bowler_id: effectiveBowlerId,
    runs_off_bat: runsOffBat,
    extra_runs: baseExtra,
    extra_type: input.extraType,
    is_wicket: input.isWicket,
    wicket_type: input.isWicket ? input.wicketType || "CAUGHT" : null,
    dismissed_player_id: input.isWicket ? effectiveStrikerId : null,
    commentary: autoCommentary,
    total_runs_after: nextRuns,
    total_wickets_after: nextWickets,
    total_legal_balls_after: nextBalls,
    created_by_user_id: input.actorUserId,
    created_at: now,
  };

  const sb = getSupabaseServerClient();
  if (sb) {
    const { error } = await sb.from("ball_by_ball_events").insert(ballRecord);
    if (error) throw new Error(error.message);
  } else {
    const state = await loadLocalState();
    state.ball_by_ball_events.push(ballRecord);
    await persistLocalState(state);
  }

  // Note: Player match stats start at 0 per match and are tracked in ball_by_ball_events.
  // They are committed once to each player's career record when the match is COMPLETED.

  // Rotate strike on odd runs and at over end
  let nextStriker = effectiveStrikerId;
  let nextNonStriker = effectiveNonStrikerId;

  if (input.isWicket) {
    if (input.nextBatterId) {
      nextStriker = input.nextBatterId;
    } else if (battingSquad) {
      if (effectiveStrikerId) dismissedInInnings.add(effectiveStrikerId);
      const replacement = battingSquad.find(
        (p) => !dismissedInInnings.has(p.id) && p.id !== nextNonStriker
      );
      if (replacement) nextStriker = replacement.id;
    }
  } else if (runsOffBat % 2 === 1) {
    [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
  }
  if (legalBall && nextBalls % 6 === 0) {
    [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
  }

  const maxBalls = match.overs_limit * 6;
  let nextStatus: MatchStatus = "LIVE";
  if (isInn1 && (nextBalls >= maxBalls || nextWickets >= 10)) {
    nextStatus = "INNINGS_BREAK";
  }

  const patch: Partial<MatchRecord> = {
    status: nextStatus,
    striker_player_id: nextStriker,
    non_striker_player_id: nextNonStriker,
    current_bowler_id: effectiveBowlerId,
    ...(isInn1
      ? {
          innings1_runs: nextRuns,
          innings1_wickets: nextWickets,
          innings1_balls: nextBalls,
        }
      : {
          innings2_runs: nextRuns,
          innings2_wickets: nextWickets,
          innings2_balls: nextBalls,
        }),
  };

  // Detect immediate 2nd-innings decision (target chased or chase exhausted with defending team ahead)
  // so scoring locks immediately while allowing Undo Last Delivery or Finalize & Sync.
  if (!isInn1 && !match.is_super_over) {
    const projectedMatch: MatchRecord = { ...match, ...patch };
    const teams = await listTeams();
    const teamMap = new Map(teams.map((t) => [t.id, t]));
    const decision = getMatchDecisionInfo(projectedMatch, { teamMap });
    if (decision.decided && decision.winnerTeamId) {
      patch.winner_team_id = decision.winnerTeamId;
      patch.result_summary = decision.summary;
    }
  }

  const updatedMatch = await updateMatch(match.id, patch);
  emitRealtimeEvent("balls", "created", match.id);
  if (updatedMatch) {
    try {
      const [allTeams, allPlayers] = await Promise.all([
        listTeams(),
        listPlayers(),
      ]);
      const teamMap = new Map(allTeams.map((t) => [t.id, t]));
      const playerMap = new Map(allPlayers.map((p) => [p.id, p]));
      const momentEvents = detectExcitingMomentEvents({
        previousMatch: match,
        updatedMatch,
        ball: ballRecord,
        allMatchBalls: [...existingBalls, ballRecord],
        teamMap,
        playerMap,
      });
      if (momentEvents.length > 0) {
        await fanOutNotificationEvents(momentEvents);
      }
    } catch {
      // Never block live scoring on notification fan-out failure
    }
  }
  return { match: updatedMatch!, ball: ballRecord };
}

export async function undoLastBallDelivery(
  matchId: string
): Promise<{ match: MatchRecord; removedBall: BallEventRecord }> {
  const match = await getMatchById(matchId);
  if (!match) throw new Error("Match not found.");

  const balls = await listBallEvents(matchId, 1000);
  const currentInningsBalls = balls.filter(
    (b) => b.innings_number === match.current_innings
  );
  const lastBall = currentInningsBalls[currentInningsBalls.length - 1];
  if (!lastBall) {
    throw new Error("No deliveries available to undo in the current innings.");
  }

  // Delete last ball event (in-match player stats recompute automatically from ball_by_ball_events)
  const sb = getSupabaseServerClient();
  if (sb) {
    const { error } = await sb
      .from("ball_by_ball_events")
      .delete()
      .eq("id", lastBall.id);
    if (error) throw new Error(error.message);
  } else {
    const state = await loadLocalState();
    state.ball_by_ball_events = state.ball_by_ball_events.filter(
      (b) => b.id !== lastBall.id
    );
    await persistLocalState(state);
  }

  const isInn1 = match.current_innings === 1;
  const totalRunsOnBall = lastBall.runs_off_bat + lastBall.extra_runs;
  const revertedRuns = Math.max(
    0,
    (isInn1 ? match.innings1_runs : match.innings2_runs) - totalRunsOnBall
  );
  const revertedWickets = Math.max(
    0,
    (isInn1 ? match.innings1_wickets : match.innings2_wickets) -
      (lastBall.is_wicket ? 1 : 0)
  );
  const revertedBalls = Math.max(
    0,
    (isInn1 ? match.innings1_balls : match.innings2_balls) -
      (lastBall.legal_ball ? 1 : 0)
  );

  const updatedMatch = await updateMatch(match.id, {
    status: "LIVE",
    winner_team_id: null,
    result_summary: "",
    striker_player_id: lastBall.striker_id,
    non_striker_player_id: lastBall.non_striker_id,
    current_bowler_id: lastBall.bowler_id,
    ...(isInn1
      ? {
          innings1_runs: revertedRuns,
          innings1_wickets: revertedWickets,
          innings1_balls: revertedBalls,
        }
      : {
          innings2_runs: revertedRuns,
          innings2_wickets: revertedWickets,
          innings2_balls: revertedBalls,
        }),
  });

  emitRealtimeEvent("balls", "undo", match.id);
  try {
    await retractMatchNotifications(match.id, {
      sequenceNumber: lastBall.sequence_number,
      includeMatchWon: true,
    });
  } catch {
    // Never block undo on notification retraction
  }
  return { match: updatedMatch!, removedBall: lastBall };
}

export async function reopenMatch(
  matchId: string,
  options?: { superOver?: boolean }
): Promise<MatchRecord> {
  const match = await getMatchById(matchId);
  if (!match) throw new Error("Match not found.");

  const battingTeamId =
    match.batting_team_id ||
    (match.current_innings === 2
      ? match.innings2_team_id || match.team_b_id
      : match.innings1_team_id || match.team_a_id);
  const bowlingTeamId =
    match.bowling_team_id ||
    (battingTeamId === match.team_a_id ? match.team_b_id : match.team_a_id);

  let strikerId = match.striker_player_id;
  let nonStrikerId = match.non_striker_player_id;
  let bowlerId = match.current_bowler_id;

  if (!strikerId || !nonStrikerId || !bowlerId) {
    const [battingSquad, bowlingSquad] = await Promise.all([
      listPlayers(battingTeamId),
      listPlayers(bowlingTeamId),
    ]);
    if (!strikerId) strikerId = battingSquad[0]?.id || null;
    if (!nonStrikerId) {
      nonStrikerId =
        battingSquad.find((p) => p.id !== strikerId)?.id || null;
    }
    if (!bowlerId) {
      bowlerId =
        bowlingSquad.find(
          (p) => p.role === "BOWLER" || p.role === "ALL_ROUNDER"
        )?.id ||
        bowlingSquad[0]?.id ||
        null;
    }
  }

  const updated = await updateMatch(match.id, {
    status: "LIVE",
    winner_team_id: null,
    result_summary: "",
    is_super_over: Boolean(options?.superOver),
    striker_player_id: strikerId,
    non_striker_player_id: nonStrikerId,
    current_bowler_id: bowlerId,
  });

  if (!updated) throw new Error("Failed to reopen match.");
  if (match.status === "COMPLETED") {
    await recalculateStandings();
  }
  emitRealtimeEvent("matches", "reopened", match.id);
  try {
    await retractMatchNotifications(match.id, { includeMatchWon: true });
  } catch {
    // Never block reopen on notification retraction
  }
  return updated;
}

export async function listMatchSubstitutionsByMatchIds(
  matchIds: string[]
): Promise<Record<string, MatchSubstitutionRecord[]>> {
  const uniqueIds = Array.from(new Set(matchIds.filter(Boolean)));
  const grouped: Record<string, MatchSubstitutionRecord[]> = {};
  for (const id of uniqueIds) grouped[id] = [];
  if (uniqueIds.length === 0) return grouped;

  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("match_substitutions")
      .select("*")
      .in("match_id", uniqueIds)
      .order("created_at", { ascending: true });
    for (const row of (data as MatchSubstitutionRecord[]) ?? []) {
      if (!grouped[row.match_id]) grouped[row.match_id] = [];
      grouped[row.match_id].push(row);
    }
    return grouped;
  }

  const state = await loadLocalState();
  state.match_substitutions ||= [];
  for (const row of state.match_substitutions) {
    if (grouped[row.match_id]) {
      grouped[row.match_id].push(row);
    }
  }
  return grouped;
}

export async function substituteInjuredPlayer(input: {
  matchId: string;
  teamId: string;
  outPlayerId: string;
  inPlayerId: string;
  reason?: string;
  actorUserId: string;
}): Promise<{ match: MatchRecord; substitution: MatchSubstitutionRecord }> {
  const match = await getMatchById(input.matchId);
  if (!match) throw new Error("Match not found.");
  if (isMatchDecided(match)) {
    throw new MatchDecidedError();
  }
  if (match.status !== "LIVE") {
    throw new Error(
      `Substitutions are only allowed while the match is LIVE (current: ${match.status}).`
    );
  }
  if (input.teamId !== match.team_a_id && input.teamId !== match.team_b_id) {
    throw new Error("Selected team is not part of this match.");
  }
  if (input.outPlayerId === input.inPlayerId) {
    throw new Error("Substitute player must be different from the injured player.");
  }

  const [outPlayer, inPlayer] = await Promise.all([
    getPlayerById(input.outPlayerId),
    getPlayerById(input.inPlayerId),
  ]);
  if (!outPlayer || outPlayer.team_id !== input.teamId) {
    throw new Error("Injured player does not belong to the selected team.");
  }
  if (!inPlayer || inPlayer.team_id !== input.teamId) {
    throw new Error("Substitute player does not belong to the selected team.");
  }

  const currentBalls =
    match.current_innings === 1 ? match.innings1_balls : match.innings2_balls;
  const overBall = formatOvers(currentBalls);
  const now = new Date().toISOString();
  const cleanReason = (input.reason || "Injury").trim().slice(0, 120) || "Injury";

  const subRecord: MatchSubstitutionRecord = {
    id: crypto.randomUUID(),
    match_id: match.id,
    team_id: input.teamId,
    out_player_id: input.outPlayerId,
    in_player_id: input.inPlayerId,
    reason: cleanReason,
    over_ball: overBall,
    created_by: input.actorUserId,
    created_at: now,
  };

  const sb = getSupabaseServerClient();
  if (sb) {
    const { error } = await sb.from("match_substitutions").insert(subRecord);
    if (error) throw new Error(error.message);
  } else {
    const state = await loadLocalState();
    state.match_substitutions ||= [];
    state.match_substitutions.push(subRecord);
    await persistLocalState(state);
  }

  // Assign substitute into any active striker / non-striker / bowler slot
  // while preserving all prior runs, balls, wickets, and overs of outPlayer in ball_by_ball_events.
  const patch: Partial<MatchRecord> = {};
  if (match.striker_player_id === input.outPlayerId) {
    patch.striker_player_id = input.inPlayerId;
  }
  if (match.non_striker_player_id === input.outPlayerId) {
    patch.non_striker_player_id = input.inPlayerId;
  }
  if (match.current_bowler_id === input.outPlayerId) {
    patch.current_bowler_id = input.inPlayerId;
  }

  const updatedMatch =
    Object.keys(patch).length > 0
      ? (await updateMatch(match.id, patch)) || match
      : match;

  emitRealtimeEvent("matches", "substitution", match.id);
  try {
    const teams = await listTeams();
    const teamMap = new Map(teams.map((t) => [t.id, t]));
    await fanOutNotificationEvents([
      buildPlayerSubstitutionEvent({
        match: updatedMatch,
        sub: subRecord,
        team: teamMap.get(input.teamId),
        outPlayer,
        inPlayer,
        teamA: teamMap.get(updatedMatch.team_a_id),
        teamB: teamMap.get(updatedMatch.team_b_id),
      }),
    ]);
  } catch {
    // Never block substitution on notification fan-out
  }

  return { match: updatedMatch, substitution: subRecord };
}

export async function suspendMatchForTomorrow(input: {
  matchId: string;
  resumeAt?: string | null;
}): Promise<MatchRecord> {
  const match = await getMatchById(input.matchId);
  if (!match) throw new Error("Match not found.");
  if (isMatchDecided(match)) {
    throw new MatchDecidedError();
  }
  if (match.status !== "LIVE" && match.status !== "INNINGS_BREAK") {
    throw new Error(
      `Only a LIVE or INNINGS_BREAK match can be suspended for tomorrow (current: ${match.status}).`
    );
  }

  const fallbackTomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const resumeIso =
    input.resumeAt && !Number.isNaN(new Date(input.resumeAt).getTime())
      ? new Date(input.resumeAt).toISOString()
      : fallbackTomorrow;

  const updated = await updateMatch(match.id, {
    status: "SUSPENDED",
    resume_at: resumeIso,
  });
  if (!updated) throw new Error("Failed to suspend match.");

  emitRealtimeEvent("matches", "suspended", match.id);
  try {
    const teams = await listTeams();
    const teamMap = new Map(teams.map((t) => [t.id, t]));
    await fanOutNotificationEvents([
      buildMatchSuspendedEvent({
        match: updated,
        teamA: teamMap.get(updated.team_a_id),
        teamB: teamMap.get(updated.team_b_id),
      }),
    ]);
  } catch {
    // Never block suspend on notification fan-out
  }
  return updated;
}

export async function resumeSuspendedMatch(matchId: string): Promise<MatchRecord> {
  const match = await getMatchById(matchId);
  if (!match) throw new Error("Match not found.");
  if (match.status !== "SUSPENDED") {
    throw new Error("Only a SUSPENDED match can be resumed.");
  }

  const updated = await updateMatch(match.id, {
    status: "LIVE",
    resume_at: null,
  });
  if (!updated) throw new Error("Failed to resume match.");

  emitRealtimeEvent("matches", "resumed", match.id);
  try {
    const teams = await listTeams();
    const teamMap = new Map(teams.map((t) => [t.id, t]));
    await fanOutNotificationEvents([
      buildMatchResumedEvent({
        match: updated,
        teamA: teamMap.get(updated.team_a_id),
        teamB: teamMap.get(updated.team_b_id),
      }),
    ]);
  } catch {
    // Never block resume on notification fan-out
  }
  return updated;
}

export async function switchToSecondInnings(matchId: string): Promise<MatchRecord> {
  const match = await getMatchById(matchId);
  if (!match) throw new Error("Match not found.");
  if (match.current_innings === 2) {
    throw new Error("Match is already in the 2nd innings.");
  }

  const nextBattingTeamId =
    match.innings2_team_id ||
    (match.batting_team_id === match.team_a_id ? match.team_b_id : match.team_a_id);
  const nextBowlingTeamId =
    match.innings1_team_id ||
    (nextBattingTeamId === match.team_a_id ? match.team_b_id : match.team_a_id);

  const [battingPlayers, bowlingPlayers] = await Promise.all([
    listPlayers(nextBattingTeamId),
    listPlayers(nextBowlingTeamId),
  ]);

  const updated = await updateMatch(match.id, {
    status: "LIVE",
    current_innings: 2,
    batting_team_id: nextBattingTeamId,
    bowling_team_id: nextBowlingTeamId,
    innings2_team_id: nextBattingTeamId,
    target_runs: match.innings1_runs + 1,
    striker_player_id: battingPlayers[0]?.id || null,
    non_striker_player_id: battingPlayers[1]?.id || null,
    current_bowler_id:
      bowlingPlayers.find((p) => p.role === "BOWLER" || p.role === "ALL_ROUNDER")
        ?.id ||
      bowlingPlayers[0]?.id ||
      null,
  });

  if (!updated) throw new Error("Failed to switch innings.");
  return updated;
}

// =============================================================================
// PLAYER MATCH STATS & TOURNAMENT RECORDS (Trigger-Synced Cumulative Records)
// =============================================================================

function recalculateLocalPlayerTournamentRecord(
  state: LocalDatabaseState,
  playerId: string
): PlayerTournamentRecord | null {
  const playerIdx = state.players.findIndex((p) => p.id === playerId);
  if (playerIdx === -1) return null;

  const statsList = (state.player_match_stats || []).filter(
    (s) => s.player_id === playerId
  );

  let runs = 0;
  let ballsFaced = 0;
  let fours = 0;
  let sixes = 0;
  let wickets = 0;
  let oversBowledBalls = 0;
  let runsConceded = 0;
  let highestScore = 0;
  let bestBowling = "0/0";

  for (const s of statsList) {
    runs += Math.max(0, s.runs);
    ballsFaced += Math.max(0, s.balls_faced);
    fours += Math.max(0, s.fours);
    sixes += Math.max(0, s.sixes);
    wickets += Math.max(0, s.wickets);
    oversBowledBalls += Math.max(0, s.overs_bowled_balls);
    runsConceded += Math.max(0, s.runs_conceded);
    highestScore = Math.max(highestScore, Math.max(0, s.runs));
    bestBowling = pickBestBowlingFigure(bestBowling, s.wickets, s.runs_conceded);
  }

  const matchesPlayed = statsList.length;
  const mvpPoints = Number(
    (runs + fours + sixes * 2 + wickets * 15).toFixed(2)
  );
  const now = new Date().toISOString();

  const record: PlayerTournamentRecord = {
    player_id: playerId,
    runs,
    balls_faced: ballsFaced,
    fours,
    sixes,
    wickets,
    overs_bowled: ballsToOversNumeric(oversBowledBalls),
    overs_bowled_balls: oversBowledBalls,
    runs_conceded: runsConceded,
    highest_score: highestScore,
    best_bowling: bestBowling,
    matches_played: matchesPlayed,
    mvp_points: mvpPoints,
    updated_at: now,
  };

  if (!state.player_tournament_records) {
    state.player_tournament_records = {};
  }
  state.player_tournament_records[playerId] = record;

  state.players[playerIdx] = {
    ...state.players[playerIdx],
    matches_played: matchesPlayed,
    runs_scored: runs,
    balls_faced: ballsFaced,
    fours,
    sixes,
    highest_score: highestScore,
    wickets_taken: wickets,
    overs_bowled_balls: oversBowledBalls,
    runs_conceded: runsConceded,
    best_bowling: bestBowling,
    mvp_points: mvpPoints,
    updated_at: now,
  };

  return record;
}

export async function listPlayerTournamentRecords(): Promise<
  Record<string, PlayerTournamentRecord>
> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("player_tournament_records")
      .select("*");
    if (!error && data) {
      const map: Record<string, PlayerTournamentRecord> = {};
      for (const row of data as PlayerTournamentRecord[]) {
        map[row.player_id] = {
          ...row,
          overs_bowled: Number(row.overs_bowled || 0),
          mvp_points: Number(row.mvp_points || 0),
        };
      }
      return map;
    }
    return {};
  }

  const state = await loadLocalState();
  const map: Record<string, PlayerTournamentRecord> = {
    ...(state.player_tournament_records || {}),
  };
  for (const p of state.players) {
    if (!map[p.id]) {
      map[p.id] = {
        player_id: p.id,
        runs: p.runs_scored,
        balls_faced: p.balls_faced,
        fours: p.fours,
        sixes: p.sixes,
        wickets: p.wickets_taken,
        overs_bowled: ballsToOversNumeric(p.overs_bowled_balls),
        overs_bowled_balls: p.overs_bowled_balls,
        runs_conceded: p.runs_conceded,
        highest_score: p.highest_score,
        best_bowling: p.best_bowling || "0/0",
        matches_played: p.matches_played,
        mvp_points: p.mvp_points,
        updated_at: p.updated_at,
      };
    }
  }
  return map;
}

export function mergePlayersWithTournamentRecords(
  players: PlayerRecord[],
  records: Record<string, PlayerTournamentRecord>
): PlayerRecord[] {
  return players.map((p) => {
    const rec = records[p.id];
    if (!rec) return p;
    return {
      ...p,
      matches_played: rec.matches_played,
      runs_scored: rec.runs,
      balls_faced: rec.balls_faced,
      fours: rec.fours,
      sixes: rec.sixes,
      highest_score: rec.highest_score,
      wickets_taken: rec.wickets,
      overs_bowled_balls: rec.overs_bowled_balls,
      runs_conceded: rec.runs_conceded,
      best_bowling: rec.best_bowling || p.best_bowling || "0/0",
      mvp_points: rec.mvp_points,
    };
  });
}

export async function upsertMatchPlayerStatsBatch(
  entries: Array<{
    match_id: string;
    player_id: string;
    team_id: string | null;
    runs: number;
    balls_faced: number;
    fours: number;
    sixes: number;
    overs_bowled_balls: number;
    runs_conceded: number;
    wickets: number;
  }>
): Promise<void> {
  if (entries.length === 0) return;
  const now = new Date().toISOString();

  const normalized = entries.map((e) => {
    const runs = Math.max(0, Math.floor(e.runs));
    const ballsFaced = Math.max(0, Math.floor(e.balls_faced));
    const fours = Math.max(0, Math.floor(e.fours));
    const sixes = Math.max(0, Math.floor(e.sixes));
    const oversBalls = Math.max(0, Math.floor(e.overs_bowled_balls));
    const runsConceded = Math.max(0, Math.floor(e.runs_conceded));
    const wickets = Math.min(10, Math.max(0, Math.floor(e.wickets)));
    return {
      match_id: e.match_id,
      player_id: e.player_id,
      team_id: e.team_id,
      runs,
      balls_faced: ballsFaced,
      fours,
      sixes,
      overs_bowled: ballsToOversNumeric(oversBalls),
      overs_bowled_balls: oversBalls,
      runs_conceded: runsConceded,
      wickets,
      updated_at: now,
    };
  });

  const sb = getSupabaseServerClient();
  if (sb) {
    // Upserting into player_match_stats fires PostgreSQL trigger
    // trg_player_match_stats_sync -> recalculates player_tournament_records + players
    const { error } = await sb
      .from("player_match_stats")
      .upsert(normalized, { onConflict: "match_id,player_id" });
    if (error) {
      throw new Error(`Failed to upsert player_match_stats: ${error.message}`);
    }
    return;
  }

  const state = await loadLocalState();
  if (!state.player_match_stats) {
    state.player_match_stats = [];
  }
  const touchedPlayers = new Set<string>();

  for (const row of normalized) {
    const existingIdx = state.player_match_stats.findIndex(
      (s) => s.match_id === row.match_id && s.player_id === row.player_id
    );
    if (existingIdx !== -1) {
      state.player_match_stats[existingIdx] = {
        ...state.player_match_stats[existingIdx],
        ...row,
      };
    } else {
      state.player_match_stats.push({
        id: crypto.randomUUID(),
        ...row,
        created_at: now,
      });
    }
    touchedPlayers.add(row.player_id);
  }

  // Mirror PostgreSQL trigger: recalculate & upsert player_tournament_records
  for (const pid of touchedPlayers) {
    recalculateLocalPlayerTournamentRecord(state, pid);
  }
  await persistLocalState(state);
}

export async function completeMatchAndSyncRecords(input: {
  matchId: string;
  winnerTeamId?: string | null;
  resultSummary?: string;
  playerOfMatchId?: string | null;
}): Promise<MatchRecord> {
  const match = await getMatchById(input.matchId);
  if (!match) throw new Error("Match not found.");

  const teams = await listTeams();
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const computed = computeMatchResultSummary(match, teamMap, input.winnerTeamId);

  const matchBalls = await listBallEvents(match.id, 1000);
  const matchStats = computeFullMatchPlayerStats(matchBalls);

  // Auto-select Man of the Match from match impact if Controller did not pick one explicitly
  let resolvedPomId = input.playerOfMatchId ?? match.player_of_match_id ?? null;
  if (!resolvedPomId) {
    const candidateIds = new Set<string>([
      ...Object.keys(matchStats.batting),
      ...Object.keys(matchStats.bowling),
    ]);
    let bestId: string | null = null;
    let bestImpact = -1;
    for (const pid of candidateIds) {
      const bat = matchStats.batting[pid];
      const bowl = matchStats.bowling[pid];
      const impact =
        (bat?.runs ?? 0) +
        (bat?.fours ?? 0) +
        (bat?.sixes ?? 0) * 2 +
        (bowl?.wickets ?? 0) * 20;
      if (impact > bestImpact) {
        bestImpact = impact;
        bestId = pid;
      }
    }
    resolvedPomId = bestId;
  }

  const updated = await updateMatch(match.id, {
    status: "COMPLETED",
    winner_team_id: computed.winnerTeamId,
    result_summary: input.resultSummary?.trim() || computed.summary,
    player_of_match_id: resolvedPomId,
    is_super_over: false,
    striker_player_id: null,
    non_striker_player_id: null,
    current_bowler_id: null,
  });

  if (!updated) throw new Error("Failed to complete match.");

  // Upsert per-match rows into player_match_stats (idempotent on (match_id, player_id)).
  // In PostgreSQL, trg_player_match_stats_sync automatically recalculates and upserts
  // cumulative stats into player_tournament_records; in local fallback we mirror the trigger.
  const [playersA, playersB] = await Promise.all([
    listPlayers(match.team_a_id),
    listPlayers(match.team_b_id),
  ]);
  const involvedMap = new Map<string, PlayerRecord>();
  for (const p of [...playersA, ...playersB]) {
    if (
      p.is_playing_xi ||
      matchStats.batting[p.id] ||
      matchStats.bowling[p.id]
    ) {
      involvedMap.set(p.id, p);
    }
  }

  const matchStatRows = Array.from(involvedMap.values()).map((p) => {
    const bat = matchStats.batting[p.id];
    const bowl = matchStats.bowling[p.id];
    return {
      match_id: match.id,
      player_id: p.id,
      team_id: p.team_id,
      runs: bat?.runs ?? 0,
      balls_faced: bat?.balls ?? 0,
      fours: bat?.fours ?? 0,
      sixes: bat?.sixes ?? 0,
      overs_bowled_balls: bowl?.legalBalls ?? 0,
      runs_conceded: bowl?.runsConceded ?? 0,
      wickets: bowl?.wickets ?? 0,
    };
  });

  if (matchStatRows.length > 0) {
    await upsertMatchPlayerStatsBatch(matchStatRows);
    emitRealtimeEvent("players", "career_synced", match.id);
  }

  await recalculateStandings();
  try {
    await maybeAutoSendMatchAlert(updated.id, "MATCH_COMPLETED");
  } catch {
    // Never block match completion if webhook fails
  }
  try {
    const teams = await listTeams();
    const teamMap = new Map(teams.map((t) => [t.id, t]));
    const teamA = teamMap.get(updated.team_a_id);
    const teamB = teamMap.get(updated.team_b_id);
    const matchTag = `${teamA?.short_code || "T1"} vs ${teamB?.short_code || "T2"}`;
    await fanOutNotificationEvents([
      {
        category: "MOMENT",
        event_type: "MATCH_WON",
        title: `Match Result: ${matchTag}`,
        body:
          updated.result_summary ||
          "Match completed! View the official scoreboard and updated standings.",
        href: "/dashboard",
        match_id: updated.id,
        team_ids: [updated.team_a_id, updated.team_b_id],
        idempotency_key: buildNotificationIdempotencyKey({
          matchId: updated.id,
          eventType: "MATCH_WON",
        }),
      },
    ]);
  } catch {
    // Never block match completion on notification fan-out failure
  }
  return updated;
}

function buildCommentary(params: {
  overLabel: string;
  strikerName: string;
  bowlerName: string;
  runsOffBat: number;
  extraType: ExtraDeliveryType;
  extraRuns: number;
  isWicket: boolean;
  wicketType: WicketDismissalType | null;
}): string {
  const { overLabel, strikerName, bowlerName, runsOffBat, extraType, extraRuns, isWicket, wicketType } =
    params;
  if (isWicket) {
    return `${overLabel} ${bowlerName} to ${strikerName}: OUT! (${wicketType || "WICKET"}) Big breakthrough!`;
  }
  if (extraType === "WIDE") {
    return `${overLabel} ${bowlerName} to ${strikerName}: WIDE signaled (+${extraRuns} extra).`;
  }
  if (extraType === "NO_BALL") {
    return `${overLabel} ${bowlerName} to ${strikerName}: NO BALL! Free hit coming up (+${runsOffBat + extraRuns} runs).`;
  }
  if (extraType === "BYE" || extraType === "LEG_BYE") {
    return `${overLabel} ${bowlerName} to ${strikerName}: ${extraRuns} ${extraType.toLowerCase().replace("_", " ")}.`;
  }
  if (runsOffBat === 6) {
    return `${overLabel} ${bowlerName} to ${strikerName}: MASSIVE SIX! Cleanly launched into the stands!`;
  }
  if (runsOffBat === 4) {
    return `${overLabel} ${bowlerName} to ${strikerName}: CRISP FOUR! Pierces the infield to the rope!`;
  }
  if (runsOffBat === 0) {
    return `${overLabel} ${bowlerName} to ${strikerName}: Tight delivery, no run.`;
  }
  return `${overLabel} ${bowlerName} to ${strikerName}: Worked away for ${runsOffBat} run${runsOffBat > 1 ? "s" : ""}.`;
}

// =============================================================================
// LIVE AUCTION ENGINE (Tiered Increments, Purse Reserve Check, Undo, Atomic Sale)
// =============================================================================

export async function listAuctionBids(playerId?: string): Promise<AuctionBidRecord[]> {
  const sb = getSupabaseServerClient();
  if (sb) {
    let query = sb
      .from("auction_bids")
      .select("*")
      .neq("status", "UNDONE");
    if (playerId) {
      query = query
        .eq("player_id", playerId)
        .order("bid_amount", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(80);
    } else {
      query = query
        .order("created_at", { ascending: false })
        .order("bid_amount", { ascending: false })
        .limit(80);
    }
    const { data } = await query;
    return (data as AuctionBidRecord[]) ?? [];
  }
  const state = await loadLocalState();
  const filtered = state.auction_bids.filter(
    (b) => b.status !== "UNDONE" && (!playerId || b.player_id === playerId)
  );
  return [...filtered].sort((a, b) => {
    if (playerId) {
      if (b.bid_amount !== a.bid_amount) return b.bid_amount - a.bid_amount;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    }
    const timeDiff = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    if (timeDiff !== 0) return timeDiff;
    return b.bid_amount - a.bid_amount;
  });
}

export class AuctionEligibilityError extends Error {
  readonly statusCode: 400 | 409;
  readonly code: AuctionEligibilityCode;

  constructor(
    message: string,
    statusCode: 400 | 409 = 409,
    code: AuctionEligibilityCode = "QUOTA_FULL"
  ) {
    super(message);
    this.name = "AuctionEligibilityError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export async function placeAuctionBid(input: {
  playerId: string;
  teamId: string;
  bidAmount?: number;
  customIncrement?: number | null;
  lowBandStep?: LowBandStep;
  highBandStep?: HighBandStep;
  openingRaise?: boolean;
  actorUserId: string;
}): Promise<{ bid: AuctionBidRecord; bidCount: number; incrementApplied: number; tierLabel: string }> {
  const [config, player, team, allTeams, allPlayers, existingBids] = await Promise.all([
    getTournamentConfig(),
    getPlayerById(input.playerId),
    getTeamById(input.teamId),
    listTeams(),
    listPlayers(),
    listAuctionBids(input.playerId),
  ]);

  if (!player) throw new Error("Auction player not found.");
  if (player.auction_status !== "ON_BLOCK") {
    throw new Error("This player is not currently on the auction block.");
  }
  if (!team) throw new Error("Bidding team not found.");

  // Two-Phase Auction & Mandatory Playing XI Squad Quota Enforcement
  const eligibility = evaluateTeamBidEligibility({
    teams: allTeams,
    players: allPlayers,
    teamId: team.id,
    playerRole: player.role,
    maxSquadSize: team.max_squad_size || DEFAULT_MAX_SQUAD_SIZE,
  });
  if (!eligibility.eligible) {
    throw new AuctionEligibilityError(
      eligibility.reason || `${team.name} is not eligible to bid on this player.`,
      409,
      eligibility.code
    );
  }

  const validBids = existingBids.filter(
    (b) => b.status === "ACTIVE" || b.status === "OUTBID"
  );
  const highestActive = validBids.find((b) => b.status === "ACTIVE") ?? null;

  if (highestActive && highestActive.team_id === team.id) {
    throw new Error(`${team.name} already holds the highest active bid.`);
  }

  const currentBidCount = Math.max(player.bid_count || 0, validBids.length);
  const currentBidAmount = highestActive ? highestActive.bid_amount : 0;

  const calc = calculateNextBidDetails(
    currentBidAmount,
    player.base_price,
    currentBidCount,
    {
      customIncrement: input.customIncrement,
      lowBandStep: input.lowBandStep,
      highBandStep: input.highBandStep,
      openingRaise: input.openingRaise,
    }
  );

  const finalBidAmount =
    typeof input.bidAmount === "number" && input.bidAmount > 0
      ? Math.max(calc.nextBid, Math.floor(input.bidAmount))
      : calc.nextBid;

  const incrementApplied =
    highestActive
      ? finalBidAmount - highestActive.bid_amount
      : finalBidAmount - player.base_price;

  // Purse + mandatory remaining slot reserve check
  const teamSquadCount = allPlayers.filter((p) => p.team_id === team.id).length;
  const purseCheck = validateTeamPurseForBid({
    purseRemaining: team.purse_remaining,
    currentSquadCount: teamSquadCount,
    proposedBid: finalBidAmount,
    maxSquadSize: team.max_squad_size || DEFAULT_MAX_SQUAD_SIZE,
    minSlotReserve: config.min_slot_reserve ?? DEFAULT_MIN_SLOT_RESERVE,
  });

  if (!purseCheck.canBid) {
    throw new Error(purseCheck.reason || `${team.name} cannot place this bid.`);
  }

  const now = new Date().toISOString();
  const bid: AuctionBidRecord = {
    id: crypto.randomUUID(),
    player_id: input.playerId,
    team_id: input.teamId,
    bid_amount: finalBidAmount,
    bid_count: calc.nextBidNumber,
    increment_applied: Math.max(0, incrementApplied),
    placed_by_user_id: input.actorUserId,
    status: "ACTIVE",
    created_at: now,
  };

  const sb = getSupabaseServerClient();
  if (sb) {
    await sb
      .from("auction_bids")
      .update({ status: "OUTBID" })
      .eq("player_id", input.playerId)
      .eq("status", "ACTIVE");
    const { error } = await sb.from("auction_bids").insert(bid);
    if (error) throw new Error(error.message);
    await sb
      .from("players")
      .update({ bid_count: calc.nextBidNumber, updated_at: now })
      .eq("id", input.playerId);
  } else {
    const state = await loadLocalState();
    state.auction_bids = state.auction_bids.map((b) =>
      b.player_id === input.playerId && b.status === "ACTIVE"
        ? { ...b, status: "OUTBID" }
        : b
    );
    state.auction_bids.push(bid);
    state.players = state.players.map((p) =>
      p.id === input.playerId
        ? { ...p, bid_count: calc.nextBidNumber, updated_at: now }
        : p
    );
    await persistLocalState(state);
  }

  emitRealtimeEvent("auction", "bid_placed", input.playerId);
  return {
    bid,
    bidCount: calc.nextBidNumber,
    incrementApplied: bid.increment_applied,
    tierLabel: calc.tierLabel,
  };
}

export async function undoLastAuctionBid(
  playerId: string
): Promise<{ undoneBid: AuctionBidRecord; restoredBid: AuctionBidRecord | null; bidCount: number }> {
  const player = await getPlayerById(playerId);
  if (!player) throw new Error("Player not found.");
  if (player.auction_status !== "ON_BLOCK") {
    throw new Error("Undo is only available while the player is ON_BLOCK.");
  }

  const bids = await listAuctionBids(playerId);
  const validBids = bids.filter(
    (b) => b.status === "ACTIVE" || b.status === "OUTBID"
  );
  const activeBid = validBids.find((b) => b.status === "ACTIVE");
  if (!activeBid) {
    throw new Error("No active bids to undo for this player.");
  }

  const remaining = validBids
    .filter((b) => b.id !== activeBid.id)
    .sort((a, b) => {
      if (b.bid_amount !== a.bid_amount) return b.bid_amount - a.bid_amount;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  const previousBid = remaining[0] ?? null;
  const nextBidCount = remaining.length;
  const now = new Date().toISOString();

  const sb = getSupabaseServerClient();
  if (sb) {
    const { error } = await sb
      .from("auction_bids")
      .update({ status: "UNDONE" })
      .eq("id", activeBid.id);
    if (error) throw new Error(error.message);

    if (previousBid) {
      await sb
        .from("auction_bids")
        .update({ status: "ACTIVE" })
        .eq("id", previousBid.id);
    }
    await sb
      .from("players")
      .update({ bid_count: nextBidCount, updated_at: now })
      .eq("id", playerId);
  } else {
    const state = await loadLocalState();
    state.auction_bids = state.auction_bids.map((b) => {
      if (b.id === activeBid.id) return { ...b, status: "UNDONE" };
      if (previousBid && b.id === previousBid.id) return { ...b, status: "ACTIVE" };
      return b;
    });
    state.players = state.players.map((p) =>
      p.id === playerId ? { ...p, bid_count: nextBidCount, updated_at: now } : p
    );
    await persistLocalState(state);
  }

  emitRealtimeEvent("auction", "bid_undone", playerId);
  return {
    undoneBid: activeBid,
    restoredBid: previousBid ? { ...previousBid, status: "ACTIVE" } : null,
    bidCount: nextBidCount,
  };
}

export async function putPlayerOnAuctionBlock(playerId: string): Promise<PlayerRecord> {
  const player = await getPlayerById(playerId);
  if (!player) throw new Error("Player not found.");
  if (
    player.registration_status === "PENDING" ||
    player.registration_status === "REJECTED"
  ) {
    throw new Error(
      "Player registration must be APPROVED by an Admin before staging on the auction block."
    );
  }
  if (player.auction_status === "SOLD") {
    throw new Error("Cannot stage a player who is already SOLD.");
  }

  // Single batched update returning any other ON_BLOCK player(s) to POOL (eliminates N+1 loop)
  const sb = getSupabaseServerClient();
  const nowIso = new Date().toISOString();
  if (sb) {
    await sb
      .from("players")
      .update({ auction_status: "POOL", updated_at: nowIso })
      .eq("auction_status", "ON_BLOCK")
      .neq("id", playerId);
  } else {
    const state = await loadLocalState();
    let changed = false;
    state.players = state.players.map((p) => {
      if (p.auction_status === "ON_BLOCK" && p.id !== playerId) {
        changed = true;
        return { ...p, auction_status: "POOL", updated_at: nowIso };
      }
      return p;
    });
    if (changed) await persistLocalState(state);
  }

  // If re-auctioning an UNSOLD player, clear any cancelled bids and start clean at bid_count = 0
  if (player.auction_status === "UNSOLD") {
    if (sb) {
      await sb
        .from("auction_bids")
        .update({ status: "CANCELLED" })
        .eq("player_id", playerId)
        .in("status", ["ACTIVE", "OUTBID"]);
    } else {
      const state = await loadLocalState();
      state.auction_bids = state.auction_bids.map((b) =>
        b.player_id === playerId && (b.status === "ACTIVE" || b.status === "OUTBID")
          ? { ...b, status: "CANCELLED" }
          : b
      );
      await persistLocalState(state);
    }
  }

  const existingBids = await listAuctionBids(playerId);
  const activeCount = existingBids.filter(
    (b) => b.status === "ACTIVE" || b.status === "OUTBID"
  ).length;

  const updated = await updatePlayer(playerId, {
    auction_status: "ON_BLOCK",
    bid_count: player.auction_status === "UNSOLD" ? 0 : activeCount,
  });
  await updateTournamentConfig({
    auction_live: true,
    active_auction_player_id: playerId,
  });
  emitRealtimeEvent("auction", "player_on_block", playerId);
  if (updated) {
    try {
      const ownerUserIds = await resolvePlayerOwnerUserIds(updated);
      await fanOutNotificationEvents(
        buildAuctionLotLiveEvents(updated, ownerUserIds)
      );
    } catch {
      // Never block auction staging on notification fan-out failure
    }
  }
  return updated!;
}

export interface AuctionCompletionState {
  auctionCompleted: boolean;
  auctionLive: boolean;
  activePlayer: PlayerRecord | null;
  remainingPoolCount: number;
  soldCount: number;
  unsoldCount: number;
  totalApprovedCount: number;
}

export function computeAuctionCompletionState(
  config: TournamentConfig,
  allPlayers: PlayerRecord[]
): AuctionCompletionState {
  const approvedPlayers = allPlayers.filter(
    (p) => !p.registration_status || p.registration_status === "APPROVED"
  );
  const activePlayer =
    approvedPlayers.find((p) => p.id === config.active_auction_player_id) ||
    approvedPlayers.find((p) => p.auction_status === "ON_BLOCK") ||
    null;

  const remainingPoolCount = approvedPlayers.filter(
    (p) =>
      p.auction_status === "POOL" ||
      p.auction_status === "UPCOMING" ||
      p.auction_status === "ON_BLOCK"
  ).length;
  const soldCount = approvedPlayers.filter(
    (p) => p.auction_status === "SOLD"
  ).length;
  const unsoldCount = approvedPlayers.filter(
    (p) => p.auction_status === "UNSOLD"
  ).length;
  const totalApprovedCount = approvedPlayers.length;

  const auctionLive = Boolean(config.auction_live && activePlayer);
  const auctionCompleted =
    !activePlayer &&
    (!config.auction_live ||
      (remainingPoolCount === 0 && (soldCount > 0 || unsoldCount > 0)));

  return {
    auctionCompleted,
    auctionLive,
    activePlayer,
    remainingPoolCount,
    soldCount,
    unsoldCount,
    totalApprovedCount,
  };
}

export async function setAuctionLiveStatus(
  action: "END" | "REOPEN"
): Promise<TournamentConfig> {
  if (action === "END") {
    const [config, allPlayers] = await Promise.all([
      getTournamentConfig(),
      listPlayers(),
    ]);
    const activePlayer =
      allPlayers.find((p) => p.id === config.active_auction_player_id) ||
      allPlayers.find((p) => p.auction_status === "ON_BLOCK") ||
      null;
    if (activePlayer) {
      throw new Error(
        `Complete the active lot for ${activePlayer.name} (SOLD or UNSOLD) before ending the auction.`
      );
    }
    const updated = await updateTournamentConfig({
      auction_live: false,
      active_auction_player_id: null,
    });
    emitRealtimeEvent("auction", "auction_ended");
    return updated;
  }

  const updated = await updateTournamentConfig({
    auction_live: true,
  });
  emitRealtimeEvent("auction", "auction_reopened");
  return updated;
}

export async function finalizeAuctionPlayer(
  playerId: string,
  outcome: "SOLD" | "UNSOLD"
): Promise<PlayerRecord> {
  const [preTeams, prePlayers] = await Promise.all([listTeams(), listPlayers()]);
  const phaseBefore = computeAuctionPhaseState(preTeams, prePlayers);

  const sb = getSupabaseServerClient();
  if (sb) {
    // Execute atomic ACID PostgreSQL RPC with FOR UPDATE row locks
    const { error } = await sb.rpc("finalize_auction_sale", {
      p_player_id: playerId,
      p_outcome: outcome,
    });
    if (error) throw new Error(error.message);

    const [updated, latestPlayers, latestTeams] = await Promise.all([
      getPlayerById(playerId),
      listPlayers(),
      listTeams(),
    ]);
    const approvedRemaining = latestPlayers.filter(
      (p) =>
        (!p.registration_status || p.registration_status === "APPROVED") &&
        (p.auction_status === "POOL" ||
          p.auction_status === "UPCOMING" ||
          p.auction_status === "ON_BLOCK")
    ).length;
    if (approvedRemaining === 0) {
      await updateTournamentConfig({
        auction_live: false,
        active_auction_player_id: null,
      });
    }
    emitRealtimeEvent("auction", outcome === "SOLD" ? "player_sold" : "player_unsold", playerId);
    emitRealtimeEvent("teams", "updated");
    emitRealtimeEvent("players", "updated", playerId);
    if (updated) {
      try {
        const phaseAfter = computeAuctionPhaseState(latestTeams, latestPlayers);
        const unlockedPhase2 =
          !phaseBefore.allTeamsPhase1Complete && phaseAfter.allTeamsPhase1Complete;
        const winningTeam = updated.team_id
          ? latestTeams.find((t) => t.id === updated.team_id) || null
          : null;
        const ownerUserIds = await resolvePlayerOwnerUserIds(updated);
        await fanOutNotificationEvents(
          buildAuctionOutcomeEvents({
            player: updated,
            outcome,
            winningTeam,
            soldPrice: updated.sold_price,
            ownerUserIds,
            unlockedPhase2,
          })
        );
      } catch {
        // Never block auction finalization on notification fan-out failure
      }
    }
    return updated!;
  }

  // Local fallback atomic in-memory + disk transaction
  const state = await loadLocalState();
  const playerIdx = state.players.findIndex((p) => p.id === playerId);
  if (playerIdx === -1) throw new Error("Player not found.");
  const now = new Date().toISOString();

  const countRemainingPool = () =>
    state.players.filter(
      (p) =>
        (!p.registration_status || p.registration_status === "APPROVED") &&
        (p.auction_status === "POOL" ||
          p.auction_status === "UPCOMING" ||
          p.auction_status === "ON_BLOCK")
    ).length;

  if (outcome === "UNSOLD") {
    state.auction_bids = state.auction_bids.map((b) =>
      b.player_id === playerId && b.status === "ACTIVE"
        ? { ...b, status: "CANCELLED" }
        : b
    );
    state.players[playerIdx] = {
      ...state.players[playerIdx],
      team_id: null,
      sold_price: 0,
      auction_price: 0,
      auction_status: "UNSOLD",
      updated_at: now,
    };
    const remainingAfterUnsold = countRemainingPool();
    state.config = {
      ...state.config,
      active_auction_player_id:
        state.config.active_auction_player_id === playerId
          ? null
          : state.config.active_auction_player_id,
      auction_live: remainingAfterUnsold === 0 ? false : state.config.auction_live,
      updated_at: now,
    };
    await persistLocalState(state);
    emitRealtimeEvent("auction", "player_unsold", playerId);
    try {
      const ownerUserIds = await resolvePlayerOwnerUserIds(state.players[playerIdx]);
      await fanOutNotificationEvents(
        buildAuctionOutcomeEvents({
          player: state.players[playerIdx],
          outcome: "UNSOLD",
          winningTeam: null,
          soldPrice: 0,
          ownerUserIds,
          unlockedPhase2: false,
        })
      );
    } catch {
      // Never block auction finalization on notification fan-out failure
    }
    return state.players[playerIdx];
  }

  const winningBidIdx = state.auction_bids.findIndex(
    (b) => b.player_id === playerId && b.status === "ACTIVE"
  );
  if (winningBidIdx === -1) {
    throw new Error("Cannot mark SOLD without an active highest bid.");
  }
  const winningBid = state.auction_bids[winningBidIdx];
  const teamIdx = state.teams.findIndex((t) => t.id === winningBid.team_id);
  if (teamIdx === -1) throw new Error("Winning team not found.");
  if (state.teams[teamIdx].purse_remaining < winningBid.bid_amount) {
    throw new Error("Winning team has insufficient remaining purse.");
  }

  // Enforce Two-Phase Squad Quotas & 11-player Wait Gate on hammer sale
  const hammerEligibility = evaluateTeamBidEligibility({
    teams: state.teams,
    players: state.players,
    teamId: winningBid.team_id,
    playerRole: state.players[playerIdx].role,
    maxSquadSize: state.teams[teamIdx].max_squad_size || DEFAULT_MAX_SQUAD_SIZE,
  });
  if (!hammerEligibility.eligible) {
    throw new AuctionEligibilityError(
      hammerEligibility.reason || "Winning team violates Phase 1 squad quota rules.",
      409,
      hammerEligibility.code
    );
  }

  // Atomic commit: deduct purse, mark bid WON, assign player & sold_price, clear block
  state.teams[teamIdx] = {
    ...state.teams[teamIdx],
    purse_remaining: state.teams[teamIdx].purse_remaining - winningBid.bid_amount,
    updated_at: now,
  };
  state.auction_bids[winningBidIdx] = {
    ...winningBid,
    status: "WON",
  };
  state.players[playerIdx] = {
    ...state.players[playerIdx],
    team_id: winningBid.team_id,
    sold_price: winningBid.bid_amount,
    auction_price: winningBid.bid_amount,
    auction_status: "SOLD",
    is_playing_xi: true,
    updated_at: now,
  };
  const remainingAfterSale = countRemainingPool();
  state.config = {
    ...state.config,
    active_auction_player_id:
      state.config.active_auction_player_id === playerId
        ? null
        : state.config.active_auction_player_id,
    auction_live: remainingAfterSale === 0 ? false : state.config.auction_live,
    updated_at: now,
  };

  await persistLocalState(state);
  emitRealtimeEvent("auction", "player_sold", playerId);
  emitRealtimeEvent("teams", "updated", winningBid.team_id);
  emitRealtimeEvent("players", "updated", playerId);
  try {
    const phaseAfter = computeAuctionPhaseState(state.teams, state.players);
    const unlockedPhase2 =
      !phaseBefore.allTeamsPhase1Complete && phaseAfter.allTeamsPhase1Complete;
    const ownerUserIds = await resolvePlayerOwnerUserIds(state.players[playerIdx]);
    await fanOutNotificationEvents(
      buildAuctionOutcomeEvents({
        player: state.players[playerIdx],
        outcome: "SOLD",
        winningTeam: state.teams[teamIdx],
        soldPrice: winningBid.bid_amount,
        ownerUserIds,
        unlockedPhase2,
      })
    );
  } catch {
    // Never block auction finalization on notification fan-out failure
  }
  return state.players[playerIdx];
}

export interface AuctionTeamDirectoryEntry extends TeamRecord {
  squadCount: number;
  slotsLeft: number;
  maxAllowedBid: number;
  reservedAmount: number;
  composition: TeamSquadComposition;
  eligibility: AuctionRoleEligibilityResult;
}

export interface AuctionConsoleSnapshot {
  config: TournamentConfig;
  teams: AuctionTeamDirectoryEntry[];
  players: PlayerRecord[];
  activePlayer: PlayerRecord | null;
  activeBids: AuctionBidRecord[];
  activeBidCount: number;
  highestActiveBid: AuctionBidRecord | null;
  nextBidPreview: ReturnType<typeof calculateNextBidDetails> | null;
  phaseState: AuctionPhaseSummary;
  dataMode: "supabase" | "local-fallback";
}

export async function getAuctionConsoleSnapshot(
  options?: AuctionBidOptions | number | null
): Promise<AuctionConsoleSnapshot> {
  const [config, teams, allPlayers, allBids] = await Promise.all([
    getTournamentConfig(),
    listTeams(),
    listPlayers(),
    listAuctionBids(),
  ]);

  const players = allPlayers.filter(
    (p) => !p.registration_status || p.registration_status === "APPROVED"
  );

  const activePlayer =
    players.find((p) => p.id === config.active_auction_player_id) ||
    players.find((p) => p.auction_status === "ON_BLOCK") ||
    null;

  const activeBids = activePlayer
    ? allBids.filter(
        (b) =>
          b.player_id === activePlayer.id &&
          (b.status === "ACTIVE" || b.status === "OUTBID")
      )
    : [];

  const highestActiveBid =
    activeBids.find((b) => b.status === "ACTIVE") || null;
  const activeBidCount = activePlayer
    ? Math.max(activePlayer.bid_count || 0, activeBids.length)
    : 0;

  const nextBidPreview = activePlayer
    ? calculateNextBidDetails(
        highestActiveBid ? highestActiveBid.bid_amount : 0,
        activePlayer.base_price,
        activeBidCount,
        options
      )
    : null;

  const phaseState = computeAuctionPhaseState(teams, allPlayers);

  const enrichedTeams: AuctionTeamDirectoryEntry[] = teams.map((t) => {
    const squadCount = allPlayers.filter((p) => p.team_id === t.id).length;
    const maxSquad = t.max_squad_size || DEFAULT_MAX_SQUAD_SIZE;
    const check = validateTeamPurseForBid({
      purseRemaining: t.purse_remaining,
      currentSquadCount: squadCount,
      proposedBid: 0,
      maxSquadSize: maxSquad,
      minSlotReserve: config.min_slot_reserve ?? DEFAULT_MIN_SLOT_RESERVE,
    });
    const eligibility = evaluateTeamBidEligibility({
      teams,
      players: allPlayers,
      teamId: t.id,
      playerRole: activePlayer?.role ?? null,
      maxSquadSize: maxSquad,
    });
    return {
      ...t,
      max_squad_size: maxSquad,
      squadCount,
      slotsLeft: check.slotsRemaining,
      maxAllowedBid: check.maxAllowedBid,
      reservedAmount: check.reservedAmount,
      composition: eligibility.composition,
      eligibility,
    };
  });

  return {
    config,
    teams: enrichedTeams,
    players,
    activePlayer,
    activeBids,
    activeBidCount,
    highestActiveBid,
    nextBidPreview,
    phaseState,
    dataMode: getDataMode(),
  };
}

// =============================================================================
// DASHBOARD SNAPSHOT
// =============================================================================

export async function getDashboardSnapshot(): Promise<DashboardSnapshot> {
  const [config, teams, allPlayers, matches, auctionBids, tournamentRecords] =
    await Promise.all([
      getTournamentConfig(),
      listTeams(),
      listPlayers(),
      listMatches(),
      listAuctionBids(),
      listPlayerTournamentRecords(),
    ]);

  const approvedPlayers = allPlayers.filter(
    (p) => !p.registration_status || p.registration_status === "APPROVED"
  );
  const players = mergePlayersWithTournamentRecords(
    approvedPlayers,
    tournamentRecords
  );

  const playedMatchIds = matches
    .filter(
      (m) =>
        m.status === "LIVE" ||
        m.status === "TOSS" ||
        m.status === "INNINGS_BREAK" ||
        m.status === "SUSPENDED" ||
        m.status === "COMPLETED"
    )
    .map((m) => m.id);
  const [recentBalls, substitutionsByMatch] = await Promise.all([
    listBallEventsByMatchIds(playedMatchIds, 500),
    listMatchSubstitutionsByMatchIds(playedMatchIds),
  ]);

  const syncedTeams = applyComputedTeamStandings(teams, matches, config);

  return {
    config,
    teams: syncedTeams,
    players,
    playerTournamentRecords: tournamentRecords,
    matches,
    recentBalls,
    substitutionsByMatch,
    auctionBids,
    dataMode: getDataMode(),
  };
}

/**
 * Public-safe dashboard snapshot with all private PII and internal actor IDs stripped
 * (no player phone/email/DOB/user ID, no team principal email/phone, no controller/bidder user IDs).
 */
export async function getPublicDashboardSnapshot(): Promise<DashboardSnapshot> {
  const full = await getDashboardSnapshot();
  const scrubbedBalls: Record<string, BallEventRecord[]> = {};
  for (const [mid, list] of Object.entries(full.recentBalls)) {
    scrubbedBalls[mid] = list.map((b) => ({
      ...b,
      created_by_user_id: null,
    }));
  }
  const scrubbedSubs: Record<string, MatchSubstitutionRecord[]> = {};
  for (const [mid, list] of Object.entries(full.substitutionsByMatch ?? {})) {
    scrubbedSubs[mid] = list.map((s) => ({
      ...s,
      created_by: null,
    }));
  }
  return {
    ...full,
    teams: full.teams.map((t) => ({
      ...t,
      principal_email: "",
      principal_phone: "",
    })),
    players: full.players.map((p) => ({
      ...p,
      contact_phone: undefined,
      contact_email: undefined,
      date_of_birth: undefined,
      registered_by_user_id: undefined,
    })),
    matches: full.matches.map((m) => ({
      ...m,
      controller_user_id: null,
    })),
    recentBalls: scrubbedBalls,
    substitutionsByMatch: scrubbedSubs,
    auctionBids: full.auctionBids.map((b) => ({
      ...b,
      placed_by_user_id: null,
    })),
  };
}

// =============================================================================
// SUPPORT TICKETS & CONTACT MESSAGES (support_tickets table + RLS)
// =============================================================================

function normalizeSupportTicketRow(
  row: Partial<ContactMessageRecord> & { ticket_id?: string }
): ContactMessageRecord {
  const code = (row.ticket_id || row.ticket_code || "").toUpperCase();
  const created = row.created_at || new Date().toISOString();
  return {
    id: row.id || crypto.randomUUID(),
    ticket_code: code,
    ticket_id: code,
    user_id: row.user_id ?? null,
    name: row.name || "",
    email: row.email || "",
    category: row.category || "GENERAL",
    subject: row.subject || "",
    message: row.message || "",
    status: row.status || "OPEN",
    admin_reply: row.admin_reply || "",
    client_ip: row.client_ip ?? null,
    created_at: created,
    updated_at: row.updated_at || created,
  };
}

export async function saveUserTicketReference(
  userId: string,
  ticketId: string
): Promise<void> {
  const cleanUser = userId.trim();
  const cleanCode = ticketId.trim().toUpperCase();
  if (!cleanUser || !cleanCode) return;

  const sb = getSupabaseServerClient();
  if (sb) {
    await sb
      .from("user_saved_tickets")
      .upsert(
        {
          user_id: cleanUser,
          ticket_code: cleanCode,
          saved_at: new Date().toISOString(),
        },
        { onConflict: "user_id,ticket_code" }
      );
    return;
  }

  const state = await loadLocalState();
  state.user_saved_tickets ||= [];
  const exists = state.user_saved_tickets.some(
    (row) => row.user_id === cleanUser && row.ticket_code === cleanCode
  );
  if (!exists) {
    state.user_saved_tickets.unshift({
      user_id: cleanUser,
      ticket_code: cleanCode,
      saved_at: new Date().toISOString(),
    });
    await persistLocalState(state);
  }
}

export async function createContactMessage(input: {
  user_id?: string | null;
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  client_ip: string | null;
}): Promise<ContactMessageRecord> {
  const now = new Date().toISOString();
  const randomPart = crypto.randomBytes(3).toString("hex").toUpperCase();
  const ticketId = `TKT-${randomPart}`;
  const id = crypto.randomUUID();
  const cleanEmail = input.email.trim().toLowerCase();

  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("support_tickets")
      .insert({
        id,
        ticket_id: ticketId,
        user_id: input.user_id ?? null,
        name: input.name.trim(),
        email: cleanEmail,
        category: input.category.trim(),
        subject: input.subject.trim(),
        message: input.message.trim(),
        status: "OPEN",
        admin_reply: "",
        client_ip: input.client_ip,
        created_at: now,
        updated_at: now,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    if (input.user_id) {
      await saveUserTicketReference(input.user_id, ticketId).catch(() => {});
    }
    emitRealtimeEvent("contact", "created", data.id);
    return normalizeSupportTicketRow(data as ContactMessageRecord);
  }

  const record = normalizeSupportTicketRow({
    id,
    ticket_id: ticketId,
    ticket_code: ticketId,
    user_id: input.user_id ?? null,
    name: input.name.trim(),
    email: cleanEmail,
    category: input.category.trim(),
    subject: input.subject.trim(),
    message: input.message.trim(),
    status: "OPEN",
    admin_reply: "",
    client_ip: input.client_ip,
    created_at: now,
    updated_at: now,
  });

  const state = await loadLocalState();
  if (!Array.isArray(state.contact_messages)) {
    state.contact_messages = [];
  }
  state.contact_messages.push(record);
  await persistLocalState(state);
  if (input.user_id) {
    await saveUserTicketReference(input.user_id, ticketId).catch(() => {});
  }
  emitRealtimeEvent("contact", "created", record.id);
  return record;
}

export async function listContactMessages(): Promise<ContactMessageRecord[]> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("support_tickets")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    return ((data as ContactMessageRecord[]) ?? []).map(normalizeSupportTicketRow);
  }
  const state = await loadLocalState();
  const list = Array.isArray(state.contact_messages)
    ? state.contact_messages
    : [];
  return [...list]
    .map(normalizeSupportTicketRow)
    .sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
}

export async function listUserSavedTickets(
  userId: string
): Promise<Array<Omit<ContactMessageRecord, "client_ip">>> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const [ownRes, savedRes] = await Promise.all([
      sb
        .from("support_tickets")
        .select(
          "id, ticket_id, user_id, name, email, category, subject, message, status, admin_reply, created_at, updated_at"
        )
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .limit(25),
      sb
        .from("user_saved_tickets")
        .select("ticket_code")
        .eq("user_id", userId)
        .order("saved_at", { ascending: false })
        .limit(25),
    ]);

    const ownRows = ((ownRes.data as ContactMessageRecord[]) ?? []).map(
      normalizeSupportTicketRow
    );
    const seen = new Set(ownRows.map((r) => r.ticket_code));
    const extraCodes = ((savedRes.data as Array<{ ticket_code: string }>) ?? [])
      .map((r) => r.ticket_code.toUpperCase())
      .filter((code) => !seen.has(code));

    let extraRows: ContactMessageRecord[] = [];
    if (extraCodes.length > 0) {
      const { data: extraData } = await sb
        .from("support_tickets")
        .select(
          "id, ticket_id, user_id, name, email, category, subject, message, status, admin_reply, created_at, updated_at"
        )
        .in("ticket_id", extraCodes);
      extraRows = ((extraData as ContactMessageRecord[]) ?? [])
        .map(normalizeSupportTicketRow)
        .filter((row) => !row.user_id || row.user_id === userId);
    }

    return [...ownRows, ...extraRows]
      .sort(
        (a, b) =>
          new Date(b.updated_at || b.created_at).getTime() -
          new Date(a.updated_at || a.created_at).getTime()
      )
      .slice(0, 25)
      .map(({ client_ip: _ip, ...safe }) => {
        void _ip;
        return safe;
      });
  }

  const state = await loadLocalState();
  const list = Array.isArray(state.contact_messages)
    ? state.contact_messages.map(normalizeSupportTicketRow)
    : [];
  const savedSet = new Set(
    (state.user_saved_tickets ?? [])
      .filter((r) => r.user_id === userId)
      .map((r) => r.ticket_code.toUpperCase())
  );

  return list
    .filter(
      (m) =>
        m.user_id === userId ||
        (!m.user_id && savedSet.has(m.ticket_code.toUpperCase()))
    )
    .sort(
      (a, b) =>
        new Date(b.updated_at || b.created_at).getTime() -
        new Date(a.updated_at || a.created_at).getTime()
    )
    .slice(0, 25)
    .map(({ client_ip: _ip, ...safe }) => {
      void _ip;
      return safe;
    });
}

export async function findContactMessageByTicket(
  ticketCode: string,
  options: {
    email?: string;
    userId?: string | null;
    isAdmin?: boolean;
  } = {}
): Promise<
  | { ticket: Omit<ContactMessageRecord, "client_ip">; forbidden?: false }
  | { ticket: null; forbidden: boolean }
> {
  const normalizedCode = ticketCode.trim().toUpperCase().replace(/^#/, "");
  const normalizedEmail = (options.email || "").trim().toLowerCase();

  let found: ContactMessageRecord | null = null;
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("support_tickets")
      .select("*")
      .ilike("ticket_id", normalizedCode)
      .maybeSingle();
    if (data) {
      found = normalizeSupportTicketRow(data as ContactMessageRecord);
    }
  } else {
    const state = await loadLocalState();
    const list = Array.isArray(state.contact_messages)
      ? state.contact_messages.map(normalizeSupportTicketRow)
      : [];
    found =
      list.find((m) => m.ticket_code.toUpperCase() === normalizedCode) ?? null;
  }

  if (!found) {
    return { ticket: null, forbidden: false };
  }

  // Strict ownership check: signed-in ticket owners or admins only;
  // guest tickets require matching email.
  if (!options.isAdmin) {
    if (found.user_id) {
      if (!options.userId || found.user_id !== options.userId) {
        return { ticket: null, forbidden: true };
      }
    } else if (!normalizedEmail || found.email.toLowerCase() !== normalizedEmail) {
      return { ticket: null, forbidden: false };
    }
  }

  const { client_ip: _ip, ...safe } = found;
  void _ip;
  return { ticket: safe, forbidden: false };
}

export async function updateContactMessage(
  messageId: string,
  patch: {
    status?: "OPEN" | "IN_PROGRESS" | "RESOLVED";
    admin_reply?: string;
  }
): Promise<ContactMessageRecord | null> {
  const now = new Date().toISOString();
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("support_tickets")
      .update({
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.admin_reply !== undefined
          ? { admin_reply: patch.admin_reply.trim() }
          : {}),
        updated_at: now,
      })
      .eq("id", messageId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    emitRealtimeEvent("contact", "updated", messageId);
    return normalizeSupportTicketRow(data as ContactMessageRecord);
  }

  const state = await loadLocalState();
  const list = Array.isArray(state.contact_messages)
    ? state.contact_messages
    : [];
  const idx = list.findIndex((m) => m.id === messageId);
  if (idx === -1) return null;

  const updated = normalizeSupportTicketRow({
    ...list[idx],
    ...(patch.status ? { status: patch.status } : {}),
    ...(patch.admin_reply !== undefined
      ? { admin_reply: patch.admin_reply.trim() }
      : {}),
    updated_at: now,
  });
  state.contact_messages[idx] = updated;
  await persistLocalState(state);
  emitRealtimeEvent("contact", "updated", messageId);
  return updated;
}

export async function deleteContactMessage(messageId: string): Promise<boolean> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { error } = await sb
      .from("support_tickets")
      .delete()
      .eq("id", messageId);
    emitRealtimeEvent("contact", "deleted", messageId);
    return !error;
  }
  const state = await loadLocalState();
  const list = Array.isArray(state.contact_messages)
    ? state.contact_messages
    : [];
  const before = list.length;
  state.contact_messages = list.filter((m) => m.id !== messageId);
  await persistLocalState(state);
  emitRealtimeEvent("contact", "deleted", messageId);
  return state.contact_messages.length < before;
}

// =============================================================================
// WHATSAPP COMMUNITY ALERTS AUTOMATION
// =============================================================================

export async function getWhatsAppConfig(): Promise<WhatsAppAlertConfig> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("whatsapp_alert_config")
      .select("*")
      .eq("id", 1)
      .maybeSingle();
    if (data) return data as WhatsAppAlertConfig;
  }
  const state = await loadLocalState();
  if (!state.whatsapp_config) {
    state.whatsapp_config = defaultWhatsAppConfig();
  }
  return state.whatsapp_config;
}

export async function updateWhatsAppConfig(
  patch: Partial<Omit<WhatsAppAlertConfig, "id" | "updated_at">>
): Promise<WhatsAppAlertConfig> {
  const current = await getWhatsAppConfig();
  const next: WhatsAppAlertConfig = {
    ...current,
    ...patch,
    id: 1,
    updated_at: new Date().toISOString(),
  };

  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("whatsapp_alert_config")
      .upsert(next, { onConflict: "id" })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    emitRealtimeEvent("alerts", "config_updated");
    return data as WhatsAppAlertConfig;
  }

  const state = await loadLocalState();
  state.whatsapp_config = next;
  await persistLocalState(state);
  emitRealtimeEvent("alerts", "config_updated");
  return next;
}

export async function listWhatsAppAlertLogs(limit = 50): Promise<WhatsAppAlertLog[]> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("whatsapp_alert_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    return (data as WhatsAppAlertLog[]) ?? [];
  }
  const state = await loadLocalState();
  const logs = Array.isArray(state.whatsapp_alert_logs)
    ? state.whatsapp_alert_logs
    : [];
  return [...logs]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, limit);
}

async function appendWhatsAppAlertLog(
  log: WhatsAppAlertLog
): Promise<WhatsAppAlertLog> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("whatsapp_alert_logs")
      .insert(log)
      .select("*")
      .single();
    if (!error && data) {
      emitRealtimeEvent("alerts", "alert_logged", log.id);
      return data as WhatsAppAlertLog;
    }
  }
  const state = await loadLocalState();
  if (!Array.isArray(state.whatsapp_alert_logs)) {
    state.whatsapp_alert_logs = [];
  }
  state.whatsapp_alert_logs.unshift(log);
  state.whatsapp_alert_logs = state.whatsapp_alert_logs.slice(0, 100);
  await persistLocalState(state);
  emitRealtimeEvent("alerts", "alert_logged", log.id);
  return log;
}

export async function clearWhatsAppAlertLogs(): Promise<void> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { error } = await sb
      .from("whatsapp_alert_logs")
      .delete()
      .not("id", "is", null);
    if (error) {
      throw new Error(`Failed to clear WhatsApp queue: ${error.message}`);
    }
    emitRealtimeEvent("alerts", "logs_cleared");
    return;
  }
  const state = await loadLocalState();
  state.whatsapp_alert_logs = [];
  await persistLocalState(state);
  emitRealtimeEvent("alerts", "logs_cleared");
}

function buildMotmStatLine(
  playerId: string,
  matchStats: ReturnType<typeof computeFullMatchPlayerStats>
): string | null {
  const parts: string[] = [];
  const bat = matchStats.batting[playerId];
  const bowl = matchStats.bowling[playerId];
  if (bat && (bat.runs > 0 || bat.balls > 0)) {
    parts.push(`${bat.runs} runs off ${bat.balls} balls`);
  }
  if (bowl && (bowl.wickets > 0 || bowl.legalBalls > 0)) {
    parts.push(`${bowl.wickets}/${bowl.runsConceded} in ${formatOvers(bowl.legalBalls)} ov`);
  }
  return parts.length > 0 ? parts.join(", ") : null;
}

export async function sendMatchWhatsAppAlert(
  matchId: string,
  eventType: "NEXT_MATCH" | "TOSS_RESULT" | "MATCH_COMPLETED"
): Promise<WhatsAppAlertLog> {
  const [waConfig, tournamentConfig, match, teams, players, allMatches] =
    await Promise.all([
      getWhatsAppConfig(),
      getTournamentConfig(),
      getMatchById(matchId),
      listTeams(),
      listPlayers(),
      listMatches(),
    ]);

  if (!match) throw new Error("Match not found for WhatsApp alert.");

  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const teamA = teamMap.get(match.team_a_id);
  const teamB = teamMap.get(match.team_b_id);

  let formatted: { headline: string; text: string };

  if (eventType === "NEXT_MATCH") {
    formatted = formatNextMatchAlert({
      tournamentName: tournamentConfig.tournament_name,
      match,
      teamA,
      teamB,
      config: waConfig,
    });
  } else if (eventType === "TOSS_RESULT") {
    const tossWinner = match.toss_winner_team_id
      ? teamMap.get(match.toss_winner_team_id)
      : teamA;
    const battingFirst = match.innings1_team_id
      ? teamMap.get(match.innings1_team_id)
      : match.batting_team_id
        ? teamMap.get(match.batting_team_id)
        : tossWinner;
    formatted = formatTossResultAlert({
      tournamentName: tournamentConfig.tournament_name,
      match,
      teamA,
      teamB,
      tossWinner,
      battingFirst,
      config: waConfig,
    });
  } else {
    const inn1Id = match.innings1_team_id || match.team_a_id;
    const inn2Id =
      match.innings2_team_id ||
      (inn1Id === match.team_a_id ? match.team_b_id : match.team_a_id);
    const winnerTeam = match.winner_team_id
      ? teamMap.get(match.winner_team_id)
      : null;
    const motm = match.player_of_match_id
      ? playerMap.get(match.player_of_match_id)
      : null;

    let motmStatLine: string | null = null;
    if (motm) {
      const balls = await listBallEvents(match.id, 1000);
      const stats = computeFullMatchPlayerStats(balls);
      motmStatLine = buildMotmStatLine(motm.id, stats);
    }

    // Automatically find the next scheduled upcoming match for "UP NEXT" continuity
    const upcomingNext = allMatches
      .filter((m) => m.id !== match.id && m.status === "UPCOMING")
      .sort(
        (a, b) =>
          new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime()
      )[0];

    formatted = formatMatchCompletedAlert({
      tournamentName: tournamentConfig.tournament_name,
      match,
      inn1Team: teamMap.get(inn1Id),
      inn2Team: teamMap.get(inn2Id),
      winnerTeam,
      manOfTheMatch: motm,
      motmStatLine,
      nextMatch: upcomingNext
        ? {
            match: upcomingNext,
            teamA: teamMap.get(upcomingNext.team_a_id),
            teamB: teamMap.get(upcomingNext.team_b_id),
          }
        : null,
      config: waConfig,
    });
  }

  return appendWhatsAppAlertLog({
    id: crypto.randomUUID(),
    event_type: eventType,
    match_id: match.id,
    headline: formatted.headline,
    message_text: formatted.text,
    status: "QUEUED_MANUAL",
    created_at: new Date().toISOString(),
  });
}

async function maybeAutoSendMatchAlert(
  matchId: string,
  eventType: "NEXT_MATCH" | "TOSS_RESULT" | "MATCH_COMPLETED"
): Promise<WhatsAppAlertLog | null> {
  const waConfig = await getWhatsAppConfig();
  if (!waConfig.enabled) return null;
  if (eventType === "NEXT_MATCH" && !waConfig.notify_next_match) return null;
  if (eventType === "TOSS_RESULT" && !waConfig.notify_toss_result) return null;
  if (eventType === "MATCH_COMPLETED" && !waConfig.notify_match_completed) {
    return null;
  }
  return sendMatchWhatsAppAlert(matchId, eventType);
}

export async function sendBreakWhatsAppAlert(
  breakType: "BREAK" | "TEA_BREAK" | "LUNCH_BREAK",
  resumeNote?: string
): Promise<WhatsAppAlertLog> {
  const [waConfig, tournamentConfig, teams, allMatches] = await Promise.all([
    getWhatsAppConfig(),
    getTournamentConfig(),
    listTeams(),
    listMatches(),
  ]);

  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const activeOrNext =
    allMatches.find((m) => m.status === "LIVE" || m.status === "TOSS") ||
    allMatches
      .filter((m) => m.status === "UPCOMING")
      .sort(
        (a, b) =>
          new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime()
      )[0] ||
    null;

  const formatted = formatBreakAlert({
    tournamentName: tournamentConfig.tournament_name,
    breakType,
    resumeNote,
    nextMatch: activeOrNext
      ? {
          match: activeOrNext,
          teamA: teamMap.get(activeOrNext.team_a_id),
          teamB: teamMap.get(activeOrNext.team_b_id),
        }
      : null,
    config: waConfig,
  });

  return appendWhatsAppAlertLog({
    id: crypto.randomUUID(),
    event_type: breakType,
    match_id: activeOrNext?.id || null,
    headline: formatted.headline,
    message_text: formatted.text,
    status: "QUEUED_MANUAL",
    created_at: new Date().toISOString(),
  });
}

export async function sendTestWhatsAppAlert(): Promise<WhatsAppAlertLog> {
  const [waConfig, tournamentConfig] = await Promise.all([
    getWhatsAppConfig(),
    getTournamentConfig(),
  ]);
  const formatted = formatTestAlert({
    tournamentName: tournamentConfig.tournament_name,
    config: waConfig,
  });

  return appendWhatsAppAlertLog({
    id: crypto.randomUUID(),
    event_type: "TEST",
    match_id: null,
    headline: formatted.headline,
    message_text: formatted.text,
    status: "QUEUED_MANUAL",
    created_at: new Date().toISOString(),
  });
}

// =============================================================================
// IN-APP NOTIFICATIONS & USER PREFERENCES (Deduplicated, RLS-Backed, Retractable)
// =============================================================================

async function resolvePlayerOwnerUserIds(player: PlayerRecord): Promise<string[]> {
  const ids = new Set<string>();
  if (player.registered_by_user_id) {
    ids.add(player.registered_by_user_id);
  }
  const contactEmail = (player.contact_email || "").trim().toLowerCase();
  if (contactEmail) {
    const users = await listUsers();
    for (const u of users) {
      if (u.email && u.email.trim().toLowerCase() === contactEmail) {
        ids.add(u.id);
      }
    }
  }
  return Array.from(ids);
}

export async function getNotificationPreferences(
  userId: string
): Promise<NotificationPreferenceRecord> {
  const sb = getSupabaseServerClient();
  if (sb) {
    const { data } = await sb
      .from("notification_preferences")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    if (data) {
      return {
        user_id: data.user_id,
        schedule_enabled: Boolean(data.schedule_enabled),
        moments_enabled: Boolean(data.moments_enabled),
        auction_enabled: Boolean(data.auction_enabled),
        followed_team_ids: Array.isArray(data.followed_team_ids)
          ? (data.followed_team_ids as string[])
          : [],
        player_reference_alerts: Boolean(data.player_reference_alerts),
        updated_at: String(data.updated_at || new Date().toISOString()),
      };
    }
    return createDefaultNotificationPreferences(userId);
  }

  const state = await loadLocalState();
  state.notification_preferences ||= {};
  return (
    state.notification_preferences[userId] ??
    createDefaultNotificationPreferences(userId)
  );
}

export async function upsertNotificationPreferences(
  userId: string,
  patch: Partial<Omit<NotificationPreferenceRecord, "user_id" | "updated_at">>
): Promise<NotificationPreferenceRecord> {
  const current = await getNotificationPreferences(userId);
  const now = new Date().toISOString();
  const next: NotificationPreferenceRecord = {
    user_id: userId,
    schedule_enabled:
      patch.schedule_enabled !== undefined
        ? Boolean(patch.schedule_enabled)
        : current.schedule_enabled,
    moments_enabled:
      patch.moments_enabled !== undefined
        ? Boolean(patch.moments_enabled)
        : current.moments_enabled,
    auction_enabled:
      patch.auction_enabled !== undefined
        ? Boolean(patch.auction_enabled)
        : current.auction_enabled,
    followed_team_ids: Array.isArray(patch.followed_team_ids)
      ? Array.from(
          new Set(
            patch.followed_team_ids
              .map((id) => String(id).trim())
              .filter(Boolean)
          )
        )
      : current.followed_team_ids,
    player_reference_alerts:
      patch.player_reference_alerts !== undefined
        ? Boolean(patch.player_reference_alerts)
        : current.player_reference_alerts,
    updated_at: now,
  };

  const sb = getSupabaseServerClient();
  if (sb) {
    const { data, error } = await sb
      .from("notification_preferences")
      .upsert(next, { onConflict: "user_id" })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return data as NotificationPreferenceRecord;
  }

  const state = await loadLocalState();
  state.notification_preferences ||= {};
  state.notification_preferences[userId] = next;
  await persistLocalState(state);
  return next;
}

export async function listUserNotifications(
  userId: string,
  limit = 40
): Promise<{ notifications: UserNotificationRecord[]; unreadCount: number }> {
  const cappedLimit = Math.min(Math.max(1, limit), 100);
  const sb = getSupabaseServerClient();
  if (sb) {
    const [listRes, unreadRes] = await Promise.all([
      sb
        .from("user_notifications")
        .select("*")
        .eq("user_id", userId)
        .eq("retracted", false)
        .order("created_at", { ascending: false })
        .limit(cappedLimit),
      sb
        .from("user_notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("retracted", false)
        .eq("is_read", false),
    ]);
    const notifications = (listRes.data as UserNotificationRecord[]) ?? [];
    const unreadCount = unreadRes.count ?? notifications.filter((n) => !n.is_read).length;
    return { notifications, unreadCount };
  }

  const state = await loadLocalState();
  state.user_notifications ||= [];
  const own = state.user_notifications
    .filter((n) => n.user_id === userId && !n.retracted)
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  const unreadCount = own.filter((n) => !n.is_read).length;
  return {
    notifications: own.slice(0, cappedLimit),
    unreadCount,
  };
}

export async function markUserNotificationsRead(
  userId: string,
  options: { ids?: string[]; markAll?: boolean }
): Promise<{ updated: number }> {
  const now = new Date().toISOString();
  const sb = getSupabaseServerClient();
  if (sb) {
    if (options.markAll) {
      const { data, error } = await sb
        .from("user_notifications")
        .update({ is_read: true, read_at: now })
        .eq("user_id", userId)
        .eq("retracted", false)
        .eq("is_read", false)
        .select("id");
      if (error) throw new Error(error.message);
      return { updated: data?.length ?? 0 };
    }
    const ids = (options.ids ?? []).filter(Boolean);
    if (ids.length === 0) return { updated: 0 };
    const { data, error } = await sb
      .from("user_notifications")
      .update({ is_read: true, read_at: now })
      .eq("user_id", userId)
      .in("id", ids)
      .eq("is_read", false)
      .select("id");
    if (error) throw new Error(error.message);
    return { updated: data?.length ?? 0 };
  }

  const state = await loadLocalState();
  state.user_notifications ||= [];
  const idSet = new Set(options.ids ?? []);
  let updated = 0;
  state.user_notifications = state.user_notifications.map((n) => {
    if (n.user_id !== userId || n.retracted || n.is_read) return n;
    if (options.markAll || idSet.has(n.id)) {
      updated += 1;
      return { ...n, is_read: true, read_at: now };
    }
    return n;
  });
  if (updated > 0) {
    await persistLocalState(state);
  }
  return { updated };
}

export async function fanOutNotificationEvents(
  events: NotificationDraftEvent[]
): Promise<number> {
  if (!events || events.length === 0) return 0;

  const [users, players] = await Promise.all([listUsers(), listPlayers()]);
  if (users.length === 0) return 0;

  const sb = getSupabaseServerClient();
  const prefMap = new Map<string, NotificationPreferenceRecord>();

  if (sb) {
    const { data } = await sb.from("notification_preferences").select("*");
    for (const row of (data as NotificationPreferenceRecord[]) ?? []) {
      prefMap.set(row.user_id, row);
    }
  } else {
    const state = await loadLocalState();
    state.notification_preferences ||= {};
    for (const row of Object.values(state.notification_preferences)) {
      prefMap.set(row.user_id, row);
    }
  }

  // Map userId -> Set of owned player IDs (by registered_by_user_id or contact_email)
  const emailToUserIds = new Map<string, string[]>();
  for (const u of users) {
    const em = (u.email || "").trim().toLowerCase();
    if (!em) continue;
    const list = emailToUserIds.get(em) ?? [];
    list.push(u.id);
    emailToUserIds.set(em, list);
  }

  const ownedPlayersByUser = new Map<string, Set<string>>();
  for (const p of players) {
    if (p.registered_by_user_id) {
      const s = ownedPlayersByUser.get(p.registered_by_user_id) ?? new Set();
      s.add(p.id);
      ownedPlayersByUser.set(p.registered_by_user_id, s);
    }
    const em = (p.contact_email || "").trim().toLowerCase();
    if (em && emailToUserIds.has(em)) {
      for (const uid of emailToUserIds.get(em)!) {
        const s = ownedPlayersByUser.get(uid) ?? new Set();
        s.add(p.id);
        ownedPlayersByUser.set(uid, s);
      }
    }
  }

  const now = new Date().toISOString();
  const rowsToInsert: UserNotificationRecord[] = [];

  for (const user of users) {
    const pref =
      prefMap.get(user.id) ?? createDefaultNotificationPreferences(user.id);
    const ownedSet = ownedPlayersByUser.get(user.id);

    for (const ev of events) {
      if (
        !shouldDeliverNotificationToUser({
          pref,
          event: ev,
          userId: user.id,
          ownedPlayerIds: ownedSet,
        })
      ) {
        continue;
      }

      rowsToInsert.push({
        id: crypto.randomUUID(),
        user_id: user.id,
        category: ev.category,
        event_type: ev.event_type,
        title: ev.title,
        body: ev.body,
        href: ev.href,
        match_id: ev.match_id ?? null,
        team_ids: ev.team_ids ?? [],
        player_id: ev.player_id ?? null,
        reference_id: ev.reference_id ?? null,
        idempotency_key: ev.idempotency_key,
        is_read: false,
        read_at: null,
        retracted: false,
        created_at: now,
      });
    }
  }

  if (rowsToInsert.length === 0) return 0;

  if (sb) {
    const { data, error } = await sb
      .from("user_notifications")
      .upsert(rowsToInsert, {
        onConflict: "user_id,idempotency_key",
        ignoreDuplicates: true,
      })
      .select("id");
    if (error) {
      // Fallback: swallow duplicate-key races silently
      return 0;
    }
    const inserted = data?.length ?? 0;
    if (inserted > 0) {
      emitRealtimeEvent("notifications", "created");
    }
    return inserted;
  }

  const state = await loadLocalState();
  state.user_notifications ||= [];
  const existingKeys = new Set(
    state.user_notifications.map((n) => `${n.user_id}::${n.idempotency_key}`)
  );
  let inserted = 0;
  for (const row of rowsToInsert) {
    const composite = `${row.user_id}::${row.idempotency_key}`;
    if (existingKeys.has(composite)) continue;
    existingKeys.add(composite);
    state.user_notifications.unshift(row);
    inserted += 1;
  }
  if (state.user_notifications.length > 2000) {
    state.user_notifications = state.user_notifications.slice(0, 2000);
  }
  if (inserted > 0) {
    await persistLocalState(state);
    emitRealtimeEvent("notifications", "created");
  }
  return inserted;
}

export async function ensureUpcomingMatchRemindersForUser(
  userId: string
): Promise<void> {
  const pref = await getNotificationPreferences(userId);
  if (!pref.schedule_enabled) return;

  const [matches, teams] = await Promise.all([listMatches(), listTeams()]);
  const nowMs = Date.now();
  const windowMs = 60 * 60 * 1000; // 60 minutes before match start
  const teamMap = new Map(teams.map((t) => [t.id, t]));

  const upcomingSoon = matches.filter((m) => {
    if (m.status !== "UPCOMING") return false;
    const schedMs = new Date(m.scheduled_at).getTime();
    return Number.isFinite(schedMs) && schedMs >= nowMs - 5 * 60 * 1000 && schedMs <= nowMs + windowMs;
  });

  if (upcomingSoon.length === 0) return;

  const reminderEvents = upcomingSoon.map((m) =>
    buildMatchReminderEvent(m, teamMap.get(m.team_a_id), teamMap.get(m.team_b_id))
  );
  await fanOutNotificationEvents(reminderEvents);
}

export async function retractMatchNotifications(
  matchId: string,
  options: { sequenceNumber?: number; includeMatchWon?: boolean }
): Promise<number> {
  const sb = getSupabaseServerClient();
  const seqPrefix =
    options.sequenceNumber !== undefined
      ? `${matchId}:${options.sequenceNumber}:`
      : null;
  const wonKey = options.includeMatchWon
    ? buildNotificationIdempotencyKey({ matchId, eventType: "MATCH_WON" })
    : null;

  if (!seqPrefix && !wonKey) return 0;

  if (sb) {
    let retractedCount = 0;
    if (seqPrefix) {
      const { data } = await sb
        .from("user_notifications")
        .delete()
        .eq("match_id", matchId)
        .like("idempotency_key", `${seqPrefix}%`)
        .select("id");
      retractedCount += data?.length ?? 0;
    }
    if (wonKey) {
      const { data } = await sb
        .from("user_notifications")
        .delete()
        .eq("match_id", matchId)
        .eq("idempotency_key", wonKey)
        .select("id");
      retractedCount += data?.length ?? 0;
    }
    if (retractedCount > 0) {
      emitRealtimeEvent("notifications", "retracted", matchId);
    }
    return retractedCount;
  }

  const state = await loadLocalState();
  state.user_notifications ||= [];
  const beforeCount = state.user_notifications.length;
  state.user_notifications = state.user_notifications.filter((n) => {
    if (n.match_id !== matchId) return true;
    const matchesSeq = Boolean(seqPrefix && n.idempotency_key.startsWith(seqPrefix));
    const matchesWon = Boolean(wonKey && n.idempotency_key === wonKey);
    return !(matchesSeq || matchesWon);
  });
  const retractedCount = beforeCount - state.user_notifications.length;
  if (retractedCount > 0) {
    await persistLocalState(state);
    emitRealtimeEvent("notifications", "retracted", matchId);
  }
  return retractedCount;
}

export interface PublicAuctionViewerRegistration {
  id: string;
  reference_id: string;
  name: string;
  photo_url: string;
  role: PlayerRole;
  jersey_number: number | null;
  registration_status: NonNullable<PlayerRecord["registration_status"]>;
  auction_status: PlayerRecord["auction_status"];
  base_price: number;
  sold_price: number;
  team: {
    id: string;
    name: string;
    short_code: string;
    logo_url?: string;
    primary_color: string;
  } | null;
}

export async function getPublicAuctionViewerPayload(
  session: { sub: string; email?: string } | null
): Promise<{
  snapshot: AuctionConsoleSnapshot;
  myRegistrations: PublicAuctionViewerRegistration[];
}> {
  const [snapshot, allPlayers, allTeams] = await Promise.all([
    getAuctionConsoleSnapshot(),
    listPlayers(),
    listTeams(),
  ]);

  const teamMap = new Map(allTeams.map((t) => [t.id, t]));
  const stripPlayerPii = (p: PlayerRecord): PlayerRecord => ({
    ...p,
    contact_phone: undefined,
    contact_email: undefined,
    date_of_birth: undefined,
    registered_by_user_id: undefined,
  });

  const safeSnapshot: AuctionConsoleSnapshot = {
    ...snapshot,
    teams: snapshot.teams.map((t) => ({
      ...t,
      principal_email: "",
      principal_phone: "",
    })),
    players: snapshot.players.map(stripPlayerPii),
    activePlayer: snapshot.activePlayer
      ? stripPlayerPii(snapshot.activePlayer)
      : null,
    activeBids: snapshot.activeBids.map((b) => ({
      ...b,
      placed_by_user_id: null,
    })),
    highestActiveBid: snapshot.highestActiveBid
      ? { ...snapshot.highestActiveBid, placed_by_user_id: null }
      : null,
  };

  const normalizedEmail = session?.email?.trim().toLowerCase() || "";
  const myRegistrations: PublicAuctionViewerRegistration[] = session
    ? allPlayers
        .filter(
          (p) =>
            p.registered_by_user_id === session.sub ||
            (Boolean(normalizedEmail) &&
              p.contact_email?.trim().toLowerCase() === normalizedEmail)
        )
        .map((p) => {
          const team = p.team_id ? teamMap.get(p.team_id) || null : null;
          return {
            id: p.id,
            reference_id: `REG-${p.id.slice(0, 8).toUpperCase()}`,
            name: p.name,
            photo_url: p.photo_url || "",
            role: p.role,
            jersey_number: p.jersey_number,
            registration_status: p.registration_status || "APPROVED",
            auction_status: p.auction_status,
            base_price: p.base_price,
            sold_price: p.sold_price || p.auction_price || 0,
            team: team
              ? {
                  id: team.id,
                  name: team.name,
                  short_code: team.short_code,
                  logo_url: team.logo_url,
                  primary_color: team.primary_color,
                }
              : null,
          };
        })
    : [];

  return { snapshot: safeSnapshot, myRegistrations };
}

export { formatOvers };

import crypto from "crypto";
import bcrypt from "bcryptjs";
import type {
  AuctionBidRecord,
  BallEventRecord,
  ContactMessageRecord,
  JerseyNumberChangeRecord,
  MatchRecord,
  MatchSubstitutionRecord,
  NotificationPreferenceRecord,
  PlayerMatchStatRecord,
  PlayerRecord,
  PlayerTournamentRecord,
  RateLimitRecord,
  TeamRecord,
  TournamentConfig,
  UserNotificationRecord,
  UserRecord,
  WhatsAppAlertConfig,
  WhatsAppAlertLog,
} from "@/types";
import { BCRYPT_SALT_ROUNDS } from "@/lib/security/password";

export interface LocalDatabaseState {
  config: TournamentConfig;
  teams: TeamRecord[];
  users: UserRecord[];
  players: PlayerRecord[];
  matches: MatchRecord[];
  ball_by_ball_events: BallEventRecord[];
  match_substitutions?: MatchSubstitutionRecord[];
  player_match_stats?: PlayerMatchStatRecord[];
  player_tournament_records?: Record<string, PlayerTournamentRecord>;
  auction_bids: AuctionBidRecord[];
  jersey_number_changes?: JerseyNumberChangeRecord[];
  notification_preferences?: Record<string, NotificationPreferenceRecord>;
  user_notifications?: UserNotificationRecord[];
  contact_messages: ContactMessageRecord[];
  user_saved_tickets?: Array<{
    user_id: string;
    ticket_code: string;
    saved_at: string;
  }>;
  rate_limits: Record<string, RateLimitRecord>;
  whatsapp_config?: WhatsAppAlertConfig;
  whatsapp_alert_logs?: WhatsAppAlertLog[];
}

/**
 * Creates a clean empty tournament state with zero hardcoded admin, controller,
 * team, or player records.
 *
 * To bootstrap an initial ADMIN account on a fresh deployment, configure
 * `BOOTSTRAP_ADMIN_USERNAME` and `BOOTSTRAP_ADMIN_PASSWORD` (plus optional
 * `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_TOTP_SECRET`) in environment
 * variables before starting the application.
 */
export async function createInitialLocalState(): Promise<LocalDatabaseState> {
  const nowIso = new Date().toISOString();
  const users: UserRecord[] = [];

  const bootstrapUsername = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim();
  const bootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const bootstrapEmail =
    process.env.BOOTSTRAP_ADMIN_EMAIL?.trim() || "admin@example.com";
  const bootstrapTotpSecret =
    process.env.BOOTSTRAP_ADMIN_TOTP_SECRET?.trim() || null;

  if (bootstrapUsername && bootstrapPassword && bootstrapPassword.length >= 8) {
    const passwordHash = await bcrypt.hash(
      bootstrapPassword,
      BCRYPT_SALT_ROUNDS
    );
    users.push({
      id: crypto.randomUUID(),
      username: bootstrapUsername,
      email: bootstrapEmail,
      password_hash: passwordHash,
      role: "ADMIN",
      display_name: "Tournament Administrator",
      team_id: null,
      totp_secret: bootstrapTotpSecret,
      totp_enabled: Boolean(bootstrapTotpSecret),
      failed_login_attempts: 0,
      locked_until: null,
      last_login_at: null,
      last_login_ip: null,
      is_active: true,
      created_at: nowIso,
      updated_at: nowIso,
    });
  }

  const config: TournamentConfig = {
    id: 1,
    tournament_name: "CricScore Premier League",
    season_label: "Season 01 · Official Tournament",
    sport_format: "T20 Cricket",
    max_teams: 8,
    overs_per_innings: 20,
    default_purse_limit: 10000000,
    min_slot_reserve: 200000,
    points_per_win: 2,
    points_per_tie: 1,
    rules_text:
      "1. Each franchise fields 11 players per match with a 20-over innings limit.\n2. Powerplay applies for overs 1-6 (max 2 fielders outside 30-yard circle).\n3. Win = 2 pts, Tie/NR = 1 pt. Net Run Rate (NRR) resolves equal points.\n4. Live Auction purse ceiling is ₹10,000,000 per franchise.",
    auction_live: false,
    active_auction_player_id: null,
    updated_at: nowIso,
  };

  return {
    config,
    teams: [],
    users,
    players: [],
    matches: [],
    ball_by_ball_events: [],
    player_match_stats: [],
    player_tournament_records: {},
    auction_bids: [],
    contact_messages: [],
    rate_limits: {},
    whatsapp_config: {
      id: 1,
      enabled: true,
      community_name: "CricScore Community",
      public_live_url: "https://cricscore.cricscore-live.workers.dev/",
      notify_next_match: true,
      notify_toss_result: true,
      notify_match_completed: true,
      include_next_match_after_result: true,
      updated_at: nowIso,
    },
    whatsapp_alert_logs: [],
  };
}

export type UserRole = "ADMIN" | "TEAM" | "CONTROLLER" | "USER";

export type PlayerRole = "BATTER" | "BOWLER" | "ALL_ROUNDER" | "WICKET_KEEPER";

export type AuctionPlayerStatus =
  | "POOL"
  | "UPCOMING"
  | "ON_BLOCK"
  | "SOLD"
  | "UNSOLD";

export type PlayerRegistrationStatus = "PENDING" | "APPROVED" | "REJECTED";

export type MatchStatus =
  | "UPCOMING"
  | "TOSS"
  | "LIVE"
  | "INNINGS_BREAK"
  | "SUSPENDED"
  | "COMPLETED"
  | "ABANDONED";

export type TossDecision = "BAT" | "BOWL";

export type ExtraDeliveryType = "NONE" | "WIDE" | "NO_BALL" | "BYE" | "LEG_BYE";

export type WicketDismissalType =
  | "BOWLED"
  | "CAUGHT"
  | "LBW"
  | "RUN_OUT"
  | "STUMPED"
  | "HIT_WICKET";

export type BidStatus = "ACTIVE" | "OUTBID" | "WON" | "UNDONE" | "CANCELLED";

export interface CoachingStaffMember {
  name: string;
  role: string;
  experience: string;
}

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  password_hash: string;
  role: UserRole;
  display_name: string;
  team_id: string | null;
  totp_secret: string | null;
  totp_enabled: boolean;
  failed_login_attempts: number;
  locked_until: string | null;
  last_login_at: string | null;
  last_login_ip: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type PublicUser = Omit<UserRecord, "password_hash" | "totp_secret"> & {
  totp_configured?: boolean;
};

export interface SessionPayload {
  sub: string;
  username: string;
  email: string;
  role: UserRole;
  displayName: string;
  teamId: string | null;
  twoFactorVerified: boolean;
  iat?: number;
  exp?: number;
  sessionStartedAt?: number;
  sessionExpiresAt?: number;
}

export interface TeamRecord {
  id: string;
  name: string;
  short_code: string;
  logo_url?: string;
  primary_color: string;
  secondary_color: string;
  motto: string;
  principal_name: string;
  principal_email: string;
  principal_phone: string;
  coaching_staff: CoachingStaffMember[];
  max_squad_size: number;
  purse_limit: number;
  purse_remaining: number;
  matches_played: number;
  matches_won: number;
  matches_lost: number;
  matches_tied: number;
  points: number;
  net_run_rate: number;
  runs_scored: number;
  overs_faced_balls: number;
  runs_conceded: number;
  overs_bowled_balls: number;
  recent_form: string[];
  created_at: string;
  updated_at: string;
}

export interface PlayerRecord {
  id: string;
  name: string;
  photo_url?: string;
  age?: number | null;
  date_of_birth?: string | null;
  contact_phone?: string;
  contact_email?: string;
  registered_by_user_id?: string | null;
  team_id: string | null;
  role: PlayerRole;
  jersey_number: number | null;
  nationality: string;
  batting_style: string;
  bowling_style: string;
  stats_summary?: string;
  registration_status?: PlayerRegistrationStatus;
  base_price: number;
  sold_price: number;
  auction_price: number;
  bid_count: number;
  auction_status: AuctionPlayerStatus;
  is_captain: boolean;
  is_playing_xi: boolean;
  matches_played: number;
  runs_scored: number;
  balls_faced: number;
  fours: number;
  sixes: number;
  highest_score: number;
  wickets_taken: number;
  overs_bowled_balls: number;
  runs_conceded: number;
  best_bowling: string;
  catches: number;
  mvp_points: number;
  created_at: string;
  updated_at: string;
}

export interface TournamentConfig {
  id: number;
  tournament_name: string;
  season_label: string;
  sport_format: string;
  max_teams: number;
  overs_per_innings: number;
  default_purse_limit: number;
  min_slot_reserve: number;
  points_per_win: number;
  points_per_tie: number;
  rules_text: string;
  auction_live: boolean;
  active_auction_player_id: string | null;
  updated_at: string;
}

export interface MatchRecord {
  id: string;
  match_number: number;
  title: string;
  venue: string;
  scheduled_at: string;
  status: MatchStatus;
  overs_limit: number;
  team_a_id: string;
  team_b_id: string;
  team_a_runs?: number;
  team_a_wickets?: number;
  team_a_overs?: number;
  team_b_runs?: number;
  team_b_wickets?: number;
  team_b_overs?: number;
  controller_user_id: string | null;
  toss_winner_team_id: string | null;
  toss_decision: TossDecision | null;
  current_innings: 1 | 2;
  batting_team_id: string | null;
  bowling_team_id: string | null;
  innings1_team_id: string | null;
  innings1_runs: number;
  innings1_wickets: number;
  innings1_balls: number;
  innings1_overs?: number;
  innings2_team_id: string | null;
  innings2_runs: number;
  innings2_wickets: number;
  innings2_balls: number;
  innings2_overs?: number;
  target_runs: number | null;
  striker_player_id: string | null;
  non_striker_player_id: string | null;
  current_bowler_id: string | null;
  winner_team_id: string | null;
  result_summary: string;
  player_of_match_id: string | null;
  is_super_over?: boolean;
  resume_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface MatchSubstitutionRecord {
  id: string;
  match_id: string;
  team_id: string;
  out_player_id: string;
  in_player_id: string;
  reason: string;
  over_ball: string;
  created_by: string | null;
  created_at: string;
}

export interface BallEventRecord {
  id: string;
  match_id: string;
  innings_number: 1 | 2;
  sequence_number: number;
  over_number: number;
  ball_in_over: number;
  legal_ball: boolean;
  batting_team_id: string;
  bowling_team_id: string;
  striker_id: string | null;
  non_striker_id: string | null;
  bowler_id: string | null;
  runs_off_bat: number;
  extra_runs: number;
  extra_type: ExtraDeliveryType;
  is_wicket: boolean;
  wicket_type: WicketDismissalType | null;
  dismissed_player_id: string | null;
  commentary: string;
  total_runs_after: number;
  total_wickets_after: number;
  total_legal_balls_after: number;
  created_by_user_id: string | null;
  created_at: string;
}

export interface AuctionBidRecord {
  id: string;
  player_id: string;
  team_id: string;
  bid_amount: number;
  bid_count: number;
  increment_applied: number;
  placed_by_user_id: string | null;
  status: BidStatus;
  created_at: string;
}

export interface JerseyNumberChangeRecord {
  id: string;
  team_id: string;
  player_id: string;
  old_number: number | null;
  new_number: number;
  changed_by: string;
  reason: string;
  created_at: string;
}

export type NotificationCategory = "SCHEDULE" | "MOMENT" | "AUCTION";

export type NotificationEventType =
  | "MATCH_SCHEDULED"
  | "MATCH_REMINDER"
  | "MATCH_SUSPENDED"
  | "MATCH_RESUMED"
  | "TOSS_RESULT"
  | "PLAYER_SUBSTITUTION"
  | "WICKET"
  | "MILESTONE_50"
  | "MILESTONE_100"
  | "FINAL_OVER_TENSION"
  | "MATCH_WON"
  | "AUCTION_LOT_LIVE"
  | "AUCTION_SOLD"
  | "AUCTION_UNSOLD"
  | "AUCTION_PHASE2_UNLOCKED"
  | "PLAYER_REF_UPDATE";

export interface NotificationPreferenceRecord {
  user_id: string;
  schedule_enabled: boolean;
  moments_enabled: boolean;
  auction_enabled: boolean;
  followed_team_ids: string[];
  player_reference_alerts: boolean;
  updated_at: string;
}

export interface UserNotificationRecord {
  id: string;
  user_id: string;
  category: NotificationCategory;
  event_type: NotificationEventType;
  title: string;
  body: string;
  href: string;
  match_id: string | null;
  team_ids: string[];
  player_id: string | null;
  reference_id: string | null;
  idempotency_key: string;
  is_read: boolean;
  read_at: string | null;
  retracted: boolean;
  created_at: string;
}

export interface RateLimitRecord {
  key: string;
  attempts: number;
  window_start: string;
  blocked_until: string | null;
  updated_at: string;
}

export type ContactTicketStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED";

export interface ContactMessageRecord {
  id: string;
  ticket_code: string;
  ticket_id?: string;
  user_id?: string | null;
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  status?: ContactTicketStatus;
  admin_reply?: string;
  client_ip: string | null;
  created_at: string;
  updated_at?: string;
}

export type WhatsAppProvider = "MANUAL";

export type WhatsAppAlertEvent =
  | "NEXT_MATCH"
  | "TOSS_RESULT"
  | "MATCH_COMPLETED"
  | "BREAK"
  | "TEA_BREAK"
  | "LUNCH_BREAK"
  | "TEST";

export type WhatsAppAlertStatus = "QUEUED_MANUAL";

export interface WhatsAppAlertConfig {
  id: number;
  enabled: boolean;
  community_name: string;
  public_live_url: string;
  notify_next_match: boolean;
  notify_toss_result: boolean;
  notify_match_completed: boolean;
  include_next_match_after_result: boolean;
  updated_at: string;
}

export interface WhatsAppAlertLog {
  id: string;
  event_type: WhatsAppAlertEvent;
  match_id: string | null;
  headline: string;
  message_text: string;
  status: WhatsAppAlertStatus;
  created_at: string;
}

export interface PlayerMatchStatRecord {
  id: string;
  match_id: string;
  player_id: string;
  team_id: string | null;
  runs: number;
  balls_faced: number;
  fours: number;
  sixes: number;
  overs_bowled: number;
  overs_bowled_balls: number;
  runs_conceded: number;
  wickets: number;
  created_at: string;
  updated_at: string;
}

export interface PlayerTournamentRecord {
  player_id: string;
  runs: number;
  balls_faced: number;
  fours: number;
  sixes: number;
  wickets: number;
  overs_bowled: number;
  overs_bowled_balls: number;
  runs_conceded: number;
  highest_score: number;
  best_bowling: string;
  matches_played: number;
  mvp_points: number;
  updated_at: string;
}

export interface DashboardSnapshot {
  config: TournamentConfig;
  teams: TeamRecord[];
  players: PlayerRecord[];
  playerTournamentRecords?: Record<string, PlayerTournamentRecord>;
  matches: MatchRecord[];
  recentBalls: Record<string, BallEventRecord[]>;
  substitutionsByMatch?: Record<string, MatchSubstitutionRecord[]>;
  auctionBids: AuctionBidRecord[];
  dataMode: "supabase" | "local-fallback";
}

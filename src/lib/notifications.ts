import { formatDateTimeIST } from "@/lib/date-ist";
import {
  computeInningsPlayerStats,
  formatCurrencyINR,
  formatOvers,
  getMatchDecisionInfo,
  isMatchDecided,
} from "@/lib/scoring";
import type {
  BallEventRecord,
  MatchRecord,
  MatchSubstitutionRecord,
  NotificationCategory,
  NotificationEventType,
  NotificationPreferenceRecord,
  PlayerRecord,
  TeamRecord,
} from "@/types";

export interface NotificationDraftEvent {
  category: NotificationCategory;
  event_type: NotificationEventType;
  title: string;
  body: string;
  href: string;
  match_id?: string | null;
  team_ids?: string[];
  player_id?: string | null;
  reference_id?: string | null;
  idempotency_key: string;
  /** If set, targets ONLY the owning user(s) of this registered player reference */
  target_user_ids?: string[] | null;
}

export function createDefaultNotificationPreferences(
  userId: string
): NotificationPreferenceRecord {
  return {
    user_id: userId,
    schedule_enabled: true,
    moments_enabled: true,
    auction_enabled: true,
    followed_team_ids: [],
    player_reference_alerts: true,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Builds deterministic idempotency keys (`match_id:delivery_seq:event_type` etc.)
 * so retries, concurrent requests, or duplicate triggers never spam users.
 */
export function buildNotificationIdempotencyKey(params: {
  matchId?: string;
  sequence?: number | string;
  eventType: NotificationEventType;
  entityId?: string;
}): string {
  if (params.matchId && params.sequence !== undefined) {
    return `${params.matchId}:${params.sequence}:${params.eventType}`;
  }
  if (params.matchId) {
    return `${params.matchId}:${params.eventType}`;
  }
  if (params.entityId && params.sequence !== undefined) {
    return `${params.entityId}:${params.sequence}:${params.eventType}`;
  }
  if (params.entityId) {
    return `${params.entityId}:${params.eventType}`;
  }
  return `global:${params.eventType}`;
}

/**
 * Evaluates whether a given user should receive a notification based on their
 * category toggles, followed teams, and registered player Reference ID setting.
 */
export function shouldDeliverNotificationToUser(params: {
  pref: NotificationPreferenceRecord;
  event: NotificationDraftEvent;
  userId: string;
  ownedPlayerIds?: Set<string>;
}): boolean {
  const { pref, event, userId, ownedPlayerIds } = params;

  // Direct player Reference ID alerts
  if (event.event_type === "PLAYER_REF_UPDATE") {
    if (!pref.player_reference_alerts) return false;
    if (event.target_user_ids && event.target_user_ids.length > 0) {
      return event.target_user_ids.includes(userId);
    }
    if (event.player_id && ownedPlayerIds) {
      return ownedPlayerIds.has(event.player_id);
    }
    return false;
  }

  // Category toggles
  if (event.category === "SCHEDULE" && !pref.schedule_enabled) return false;
  if (event.category === "MOMENT" && !pref.moments_enabled) return false;
  if (event.category === "AUCTION" && !pref.auction_enabled) return false;

  // Phase 2 unlock is tournament-wide when auction notifications are enabled
  if (event.event_type === "AUCTION_PHASE2_UNLOCKED") return true;

  // If user follows specific teams, only deliver matching team events
  // (plus any event involving their own registered player)
  if (pref.followed_team_ids && pref.followed_team_ids.length > 0) {
    const eventTeams = event.team_ids ?? [];
    const matchesFollowedTeam = eventTeams.some((tid) =>
      pref.followed_team_ids.includes(tid)
    );
    const matchesOwnPlayer = Boolean(
      pref.player_reference_alerts &&
        event.player_id &&
        ownedPlayerIds?.has(event.player_id)
    );
    if (eventTeams.length > 0 && !matchesFollowedTeam && !matchesOwnPlayer) {
      return false;
    }
  }

  return true;
}

/**
 * Builds exciting match-moment notification events for a single recorded ball.
 *
 * Strictly honors the post-win scoring lock: if `previousMatch` was already
 * decided, emits ZERO alerts (preventing any "extra runs" alerts after a win).
 */
export function detectExcitingMomentEvents(params: {
  previousMatch: MatchRecord;
  updatedMatch: MatchRecord;
  ball: BallEventRecord;
  allMatchBalls: BallEventRecord[];
  teamMap: Map<string, TeamRecord>;
  playerMap: Map<string, PlayerRecord>;
}): NotificationDraftEvent[] {
  const { previousMatch, updatedMatch, ball, allMatchBalls, teamMap, playerMap } =
    params;

  // Hard-lock safeguard: never emit alerts if match was already decided before this ball
  if (isMatchDecided(previousMatch)) {
    return [];
  }

  const events: NotificationDraftEvent[] = [];
  const teamA = teamMap.get(updatedMatch.team_a_id);
  const teamB = teamMap.get(updatedMatch.team_b_id);
  const battingTeam = teamMap.get(ball.batting_team_id);
  const matchTag = `${teamA?.short_code || "T1"} vs ${teamB?.short_code || "T2"}`;
  const teamIds = [updatedMatch.team_a_id, updatedMatch.team_b_id];
  const scoreStr = `${ball.total_runs_after}/${ball.total_wickets_after}`;
  const oversStr = formatOvers(ball.total_legal_balls_after);

  // 1. Wicket alert
  if (ball.is_wicket) {
    const dismissed = ball.dismissed_player_id
      ? playerMap.get(ball.dismissed_player_id)
      : ball.striker_id
        ? playerMap.get(ball.striker_id)
        : null;
    const bowler = ball.bowler_id ? playerMap.get(ball.bowler_id) : null;
    const dismissalLabel = (ball.wicket_type || "OUT").replace("_", " ");
    events.push({
      category: "MOMENT",
      event_type: "WICKET",
      title: `Wicket! ${dismissed?.name || "Batter"} out (${matchTag})`,
      body: `${dismissed?.name || "Batter"} dismissed (${dismissalLabel})${
        bowler ? ` by ${bowler.name}` : ""
      }. ${battingTeam?.short_code || "BAT"} ${scoreStr} (${oversStr} ov).`,
      href: "/dashboard",
      match_id: updatedMatch.id,
      team_ids: teamIds,
      player_id: dismissed?.id || null,
      idempotency_key: buildNotificationIdempotencyKey({
        matchId: updatedMatch.id,
        sequence: ball.sequence_number,
        eventType: "WICKET",
      }),
    });
  }

  // 2. Batting Milestones (50 / 100) — trigger only on the exact crossing delivery
  if (ball.striker_id && ball.runs_off_bat > 0) {
    const innStats = computeInningsPlayerStats(allMatchBalls, ball.innings_number);
    const batterStat = innStats.batting[ball.striker_id];
    if (batterStat) {
      const afterRuns = batterStat.runs;
      const beforeRuns = afterRuns - ball.runs_off_bat;
      const batter = playerMap.get(ball.striker_id);

      if (beforeRuns < 100 && afterRuns >= 100) {
        events.push({
          category: "MOMENT",
          event_type: "MILESTONE_100",
          title: `Century! ${batter?.name || "Batter"} reaches ${afterRuns}* (${matchTag})`,
          body: `${batter?.name || "Batter"} brings up a sensational 100 (${afterRuns} off ${batterStat.balls} balls). ${battingTeam?.short_code || "BAT"} ${scoreStr}.`,
          href: "/dashboard",
          match_id: updatedMatch.id,
          team_ids: teamIds,
          player_id: ball.striker_id,
          idempotency_key: buildNotificationIdempotencyKey({
            matchId: updatedMatch.id,
            sequence: ball.sequence_number,
            eventType: "MILESTONE_100",
          }),
        });
      } else if (beforeRuns < 50 && afterRuns >= 50) {
        events.push({
          category: "MOMENT",
          event_type: "MILESTONE_50",
          title: `Half-Century! ${batter?.name || "Batter"} hits ${afterRuns}* (${matchTag})`,
          body: `${batter?.name || "Batter"} passes 50 (${afterRuns} off ${batterStat.balls} balls, ${batterStat.fours}x4, ${batterStat.sixes}x6). ${battingTeam?.short_code || "BAT"} ${scoreStr}.`,
          href: "/dashboard",
          match_id: updatedMatch.id,
          team_ids: teamIds,
          player_id: ball.striker_id,
          idempotency_key: buildNotificationIdempotencyKey({
            matchId: updatedMatch.id,
            sequence: ball.sequence_number,
            eventType: "MILESTONE_50",
          }),
        });
      }
    }
  }

  const nowDecided = isMatchDecided(updatedMatch);

  // 3. Final-Over / Chase Tension (2nd innings, match still alive)
  if (!nowDecided && updatedMatch.current_innings === 2 && updatedMatch.target_runs) {
    const maxBalls = Math.max(1, updatedMatch.overs_limit) * 6;
    const ballsRemaining = Math.max(0, maxBalls - updatedMatch.innings2_balls);
    const runsNeeded = Math.max(0, updatedMatch.target_runs - updatedMatch.innings2_runs);

    if (
      runsNeeded > 0 &&
      ballsRemaining > 0 &&
      (ballsRemaining <= 6 || (ballsRemaining <= 12 && runsNeeded <= 18))
    ) {
      events.push({
        category: "MOMENT",
        event_type: "FINAL_OVER_TENSION",
        title: `Thriller Alert! ${battingTeam?.short_code || "Chasing"} need ${runsNeeded} off ${ballsRemaining} (${matchTag})`,
        body: `Target ${updatedMatch.target_runs}. ${battingTeam?.name || "Chasing team"} at ${scoreStr} (${oversStr} ov) in a tense finish.`,
        href: "/dashboard",
        match_id: updatedMatch.id,
        team_ids: teamIds,
        idempotency_key: buildNotificationIdempotencyKey({
          matchId: updatedMatch.id,
          sequence: `over-${ball.over_number}`,
          eventType: "FINAL_OVER_TENSION",
        }),
      });
    }
  }

  // 4. Match Won / Final Decision (triggered immediately when the winning ball lands)
  if (nowDecided) {
    const decision = getMatchDecisionInfo(updatedMatch, { teamMap });
    events.push({
      category: "MOMENT",
      event_type: "MATCH_WON",
      title: `Match Result: ${matchTag}`,
      body:
        updatedMatch.result_summary ||
        decision.summary ||
        "Match decided! View the official full scoreboard.",
      href: "/dashboard",
      match_id: updatedMatch.id,
      team_ids: teamIds,
      idempotency_key: buildNotificationIdempotencyKey({
        matchId: updatedMatch.id,
        eventType: "MATCH_WON",
      }),
    });
  }

  return events;
}

export function buildMatchScheduledEvent(
  match: MatchRecord,
  teamA?: TeamRecord | null,
  teamB?: TeamRecord | null
): NotificationDraftEvent {
  const matchup = `${teamA?.name || "Team A"} vs ${teamB?.name || "Team B"}`;
  const startIst = formatDateTimeIST(match.scheduled_at, { short: true });
  return {
    category: "SCHEDULE",
    event_type: "MATCH_SCHEDULED",
    title: `Match Scheduled: ${teamA?.short_code || "T1"} vs ${teamB?.short_code || "T2"}`,
    body: `${match.title} · ${matchup} at ${match.venue}. Starts ${startIst}.`,
    href: "/dashboard",
    match_id: match.id,
    team_ids: [match.team_a_id, match.team_b_id],
    idempotency_key: buildNotificationIdempotencyKey({
      matchId: match.id,
      eventType: "MATCH_SCHEDULED",
    }),
  };
}

export function buildMatchReminderEvent(
  match: MatchRecord,
  teamA?: TeamRecord | null,
  teamB?: TeamRecord | null
): NotificationDraftEvent {
  const startIst = formatDateTimeIST(match.scheduled_at, { short: true });
  return {
    category: "SCHEDULE",
    event_type: "MATCH_REMINDER",
    title: `Starting Soon: ${teamA?.short_code || "T1"} vs ${teamB?.short_code || "T2"}`,
    body: `${match.title} at ${match.venue} begins at ${startIst}. Tune into the Live Broadcast Hub.`,
    href: "/dashboard",
    match_id: match.id,
    team_ids: [match.team_a_id, match.team_b_id],
    idempotency_key: buildNotificationIdempotencyKey({
      matchId: match.id,
      eventType: "MATCH_REMINDER",
    }),
  };
}

export function buildTossNotificationEvent(
  match: MatchRecord,
  teamA?: TeamRecord | null,
  teamB?: TeamRecord | null,
  tossWinner?: TeamRecord | null
): NotificationDraftEvent {
  const matchup = `${teamA?.short_code || "T1"} vs ${teamB?.short_code || "T2"}`;
  return {
    category: "SCHEDULE",
    event_type: "TOSS_RESULT",
    title: `Toss Update (${matchup}): ${tossWinner?.short_code || "Winner"} chose to ${match.toss_decision || "BAT"}`,
    body: `${tossWinner?.name || "Toss winner"} won the toss and elected to ${
      match.toss_decision || "BAT"
    } first at ${match.venue}.${match.status === "LIVE" ? " Match is LIVE now." : ""}`,
    href: "/dashboard",
    match_id: match.id,
    team_ids: [match.team_a_id, match.team_b_id],
    idempotency_key: buildNotificationIdempotencyKey({
      matchId: match.id,
      eventType: "TOSS_RESULT",
    }),
  };
}

export function buildAuctionLotLiveEvents(
  player: PlayerRecord,
  ownerUserIds: string[]
): NotificationDraftEvent[] {
  const refId = `REG-${player.id.slice(0, 8).toUpperCase()}`;
  const events: NotificationDraftEvent[] = [
    {
      category: "AUCTION",
      event_type: "AUCTION_LOT_LIVE",
      title: `Auction Lot Live: ${player.name}`,
      body: `${player.role.replace("_", " ")} · Base Price ${formatCurrencyINR(
        player.base_price
      )}. Bidding is live in the Auction Room.`,
      href: "/auction/live",
      player_id: player.id,
      reference_id: refId,
      idempotency_key: buildNotificationIdempotencyKey({
        entityId: player.id,
        sequence: player.bid_count || 0,
        eventType: "AUCTION_LOT_LIVE",
      }),
    },
  ];

  if (ownerUserIds.length > 0) {
    events.push({
      category: "AUCTION",
      event_type: "PLAYER_REF_UPDATE",
      title: `Your Lot Is Live (${refId})`,
      body: `${player.name} (${refId}) is now ON THE BLOCK at Base Price ${formatCurrencyINR(
        player.base_price
      )}.`,
      href: "/auction/live",
      player_id: player.id,
      reference_id: refId,
      target_user_ids: ownerUserIds,
      idempotency_key: buildNotificationIdempotencyKey({
        entityId: player.id,
        sequence: `on-block-${player.bid_count || 0}`,
        eventType: "PLAYER_REF_UPDATE",
      }),
    });
  }

  return events;
}

export function buildAuctionOutcomeEvents(params: {
  player: PlayerRecord;
  outcome: "SOLD" | "UNSOLD";
  winningTeam?: TeamRecord | null;
  soldPrice?: number;
  ownerUserIds: string[];
  unlockedPhase2: boolean;
}): NotificationDraftEvent[] {
  const { player, outcome, winningTeam, soldPrice, ownerUserIds, unlockedPhase2 } =
    params;
  const refId = `REG-${player.id.slice(0, 8).toUpperCase()}`;
  const events: NotificationDraftEvent[] = [];

  if (outcome === "SOLD") {
    const priceLabel = formatCurrencyINR(soldPrice || player.sold_price || 0);
    events.push({
      category: "AUCTION",
      event_type: "AUCTION_SOLD",
      title: `SOLD: ${player.name} to ${winningTeam?.short_code || "Franchise"} (${priceLabel})`,
      body: `${player.name} (${player.role.replace("_", " ")}) acquired by ${
        winningTeam?.name || "Winning Franchise"
      } for ${priceLabel}.`,
      href: "/auction/live",
      team_ids: winningTeam ? [winningTeam.id] : [],
      player_id: player.id,
      reference_id: refId,
      idempotency_key: buildNotificationIdempotencyKey({
        entityId: player.id,
        eventType: "AUCTION_SOLD",
      }),
    });
  } else {
    events.push({
      category: "AUCTION",
      event_type: "AUCTION_UNSOLD",
      title: `UNSOLD: ${player.name}`,
      body: `${player.name} went unsold and moved to the re-auction pool.`,
      href: "/auction/live",
      player_id: player.id,
      reference_id: refId,
      idempotency_key: buildNotificationIdempotencyKey({
        entityId: player.id,
        sequence: Date.now().toString().slice(0, -4),
        eventType: "AUCTION_UNSOLD",
      }),
    });
  }

  if (ownerUserIds.length > 0) {
    events.push({
      category: "AUCTION",
      event_type: "PLAYER_REF_UPDATE",
      title:
        outcome === "SOLD"
          ? `Congratulations! You Were SOLD (${refId})`
          : `Auction Update (${refId}): Unsold Pool`,
      body:
        outcome === "SOLD"
          ? `${player.name} (${refId}) has been drafted by ${
              winningTeam?.name || "a franchise"
            } for ${formatCurrencyINR(soldPrice || player.sold_price || 0)}.`
          : `${player.name} (${refId}) moved to the unsold pool for optional re-auction.`,
      href: "/account",
      team_ids: winningTeam ? [winningTeam.id] : [],
      player_id: player.id,
      reference_id: refId,
      target_user_ids: ownerUserIds,
      idempotency_key: buildNotificationIdempotencyKey({
        entityId: player.id,
        sequence: outcome.toLowerCase(),
        eventType: "PLAYER_REF_UPDATE",
      }),
    });
  }

  if (unlockedPhase2) {
    events.push({
      category: "AUCTION",
      event_type: "AUCTION_PHASE2_UNLOCKED",
      title: "Phase 2 Unlocked · Extras Round Now Open!",
      body: "All franchises have completed their mandatory 11-player Playing XI. Open-role Extras Round bidding is now unlocked.",
      href: "/auction/live",
      idempotency_key: buildNotificationIdempotencyKey({
        entityId: "tournament",
        eventType: "AUCTION_PHASE2_UNLOCKED",
      }),
    });
  }

  return events;
}

export function buildPlayerSubstitutionEvent(params: {
  match: MatchRecord;
  sub: MatchSubstitutionRecord;
  team?: TeamRecord | null;
  outPlayer?: PlayerRecord | null;
  inPlayer?: PlayerRecord | null;
  teamA?: TeamRecord | null;
  teamB?: TeamRecord | null;
}): NotificationDraftEvent {
  const { match, sub, team, outPlayer, inPlayer, teamA, teamB } = params;
  const matchup = `${teamA?.short_code || "T1"} vs ${teamB?.short_code || "T2"}`;
  const outName = outPlayer?.name || "Injured Player";
  const inName = inPlayer?.name || "Substitute";
  const teamLabel = team?.short_code || team?.name || "Squad";
  return {
    category: "MOMENT",
    event_type: "PLAYER_SUBSTITUTION",
    title: `Substitution (${matchup}): ${inName} replaces ${outName}`,
    body: `${teamLabel} sub at ${sub.over_ball} ov (${sub.reason}): ${inName} replaces ${outName} (Injured).`,
    href: "/dashboard",
    match_id: match.id,
    team_ids: [match.team_a_id, match.team_b_id],
    player_id: sub.in_player_id,
    idempotency_key: `${match.id}:sub:${sub.id}`,
  };
}

export function buildMatchSuspendedEvent(params: {
  match: MatchRecord;
  teamA?: TeamRecord | null;
  teamB?: TeamRecord | null;
}): NotificationDraftEvent {
  const { match, teamA, teamB } = params;
  const matchup = `${teamA?.short_code || "T1"} vs ${teamB?.short_code || "T2"}`;
  const resumeLabel = match.resume_at
    ? formatDateTimeIST(match.resume_at, { short: true })
    : "tomorrow (IST)";
  return {
    category: "SCHEDULE",
    event_type: "MATCH_SUSPENDED",
    title: `Stumps (${matchup}): Match will continue tomorrow`,
    body: `Play suspended in ${match.title}. Scheduled to resume ${resumeLabel}.`,
    href: "/dashboard",
    match_id: match.id,
    team_ids: [match.team_a_id, match.team_b_id],
    idempotency_key: `${match.id}:suspended:${match.resume_at || "tomorrow"}`,
  };
}

export function buildMatchResumedEvent(params: {
  match: MatchRecord;
  teamA?: TeamRecord | null;
  teamB?: TeamRecord | null;
}): NotificationDraftEvent {
  const { match, teamA, teamB } = params;
  const matchup = `${teamA?.short_code || "T1"} vs ${teamB?.short_code || "T2"}`;
  return {
    category: "SCHEDULE",
    event_type: "MATCH_RESUMED",
    title: `Play Resumed (${matchup}): Live scoring is back!`,
    body: `${match.title} has resumed live from the saved score at ${match.venue}.`,
    href: "/dashboard",
    match_id: match.id,
    team_ids: [match.team_a_id, match.team_b_id],
    idempotency_key: `${match.id}:resumed:${match.updated_at.slice(0, 16)}`,
  };
}

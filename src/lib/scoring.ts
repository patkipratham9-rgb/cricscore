import type { BallEventRecord, MatchRecord, TeamRecord } from "@/types";

export interface InningsBatterStat {
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  wicketType: string | null;
}

export interface InningsBowlerStat {
  legalBalls: number;
  runsConceded: number;
  wickets: number;
}

export interface InningsPlayerStats {
  batting: Record<string, InningsBatterStat>;
  bowling: Record<string, InningsBowlerStat>;
  extras: number;
  totalRuns: number;
  totalWickets: number;
  totalLegalBalls: number;
}

/**
 * Computes exact in-match / per-innings batting and bowling statistics strictly
 * from recorded ball_by_ball_events so player scores always match the live scoreboard.
 */
export function computeInningsPlayerStats(
  balls: BallEventRecord[],
  inningsNumber: 1 | 2
): InningsPlayerStats {
  const batting: Record<string, InningsBatterStat> = {};
  const bowling: Record<string, InningsBowlerStat> = {};
  let extras = 0;
  let totalRuns = 0;
  let totalWickets = 0;
  let totalLegalBalls = 0;

  const ensureBatter = (id: string): InningsBatterStat => {
    if (!batting[id]) {
      batting[id] = {
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        wicketType: null,
      };
    }
    return batting[id];
  };

  const ensureBowler = (id: string): InningsBowlerStat => {
    if (!bowling[id]) {
      bowling[id] = {
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
      };
    }
    return bowling[id];
  };

  for (const b of balls) {
    if (b.innings_number !== inningsNumber) continue;

    const ballTotal = b.runs_off_bat + b.extra_runs;
    totalRuns += ballTotal;
    extras += b.extra_runs;
    if (b.legal_ball) totalLegalBalls += 1;
    if (b.is_wicket) totalWickets += 1;

    if (b.striker_id) {
      const bat = ensureBatter(b.striker_id);
      bat.runs += b.runs_off_bat;
      if (b.extra_type !== "WIDE") {
        bat.balls += 1;
      }
      if (b.runs_off_bat === 4) bat.fours += 1;
      if (b.runs_off_bat === 6) bat.sixes += 1;
    }

    if (b.is_wicket && b.dismissed_player_id) {
      const dismissed = ensureBatter(b.dismissed_player_id);
      dismissed.isOut = true;
      dismissed.wicketType = b.wicket_type || "OUT";
    }

    if (b.bowler_id) {
      const bowl = ensureBowler(b.bowler_id);
      if (b.legal_ball) bowl.legalBalls += 1;
      const conceded =
        b.extra_type === "BYE" || b.extra_type === "LEG_BYE" ? 0 : ballTotal;
      bowl.runsConceded += conceded;
      if (b.is_wicket && b.wicket_type !== "RUN_OUT") {
        bowl.wickets += 1;
      }
    }
  }

  return {
    batting,
    bowling,
    extras,
    totalRuns,
    totalWickets,
    totalLegalBalls,
  };
}

/**
 * Aggregates full-match batting & bowling totals across both innings for committing
 * into each player's career records once the match is marked COMPLETED.
 */
export function computeFullMatchPlayerStats(balls: BallEventRecord[]): {
  batting: Record<string, InningsBatterStat>;
  bowling: Record<string, InningsBowlerStat>;
} {
  const inn1 = computeInningsPlayerStats(balls, 1);
  const inn2 = computeInningsPlayerStats(balls, 2);

  const batting: Record<string, InningsBatterStat> = { ...inn1.batting };
  for (const [playerId, st] of Object.entries(inn2.batting)) {
    const prev = batting[playerId];
    if (!prev) {
      batting[playerId] = { ...st };
    } else {
      batting[playerId] = {
        runs: prev.runs + st.runs,
        balls: prev.balls + st.balls,
        fours: prev.fours + st.fours,
        sixes: prev.sixes + st.sixes,
        isOut: prev.isOut || st.isOut,
        wicketType: st.wicketType || prev.wicketType,
      };
    }
  }

  const bowling: Record<string, InningsBowlerStat> = { ...inn1.bowling };
  for (const [playerId, st] of Object.entries(inn2.bowling)) {
    const prev = bowling[playerId];
    if (!prev) {
      bowling[playerId] = { ...st };
    } else {
      bowling[playerId] = {
        legalBalls: prev.legalBalls + st.legalBalls,
        runsConceded: prev.runsConceded + st.runsConceded,
        wickets: prev.wickets + st.wickets,
      };
    }
  }

  return { batting, bowling };
}

export function pickBestBowlingFigure(
  currentBest: string,
  matchWickets: number,
  matchRunsConceded: number
): string {
  if (matchWickets <= 0) return currentBest || "0/0";
  const parts = (currentBest || "0/0").split("/");
  const prevW = Number(parts[0]) || 0;
  const prevR = Number(parts[1]) || 0;

  if (
    matchWickets > prevW ||
    (matchWickets === prevW && (prevW === 0 || matchRunsConceded < prevR))
  ) {
    return `${matchWickets}/${matchRunsConceded}`;
  }
  return currentBest || "0/0";
}

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const remBalls = safeBalls % 6;
  return `${completedOvers}.${remBalls}`;
}

export function calculateRunRate(runs: number, legalBalls: number): string {
  if (legalBalls <= 0) return "0.00";
  const overs = legalBalls / 6;
  return (runs / overs).toFixed(2);
}

export function calculateRequiredRunRate(
  targetRuns: number | null,
  currentRuns: number,
  legalBalls: number,
  oversLimit: number
): string | null {
  if (!targetRuns) return null;
  const runsNeeded = Math.max(0, targetRuns - currentRuns);
  const ballsRemaining = Math.max(0, oversLimit * 6 - legalBalls);
  if (runsNeeded === 0) return "0.00";
  if (ballsRemaining === 0) return "N/A";
  return ((runsNeeded / ballsRemaining) * 6).toFixed(2);
}

export function formatCurrencyINR(amount: number): string {
  if (amount >= 10000000) {
    return `₹${(amount / 10000000).toFixed(2)} Cr`;
  }
  if (amount >= 100000) {
    return `₹${(amount / 100000).toFixed(2)} L`;
  }
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function computeMatchResultSummary(
  match: MatchRecord,
  teamMap: Map<string, TeamRecord>,
  overrideWinnerId?: string | null
): { winnerTeamId: string | null; summary: string } {
  const inn1Team = match.innings1_team_id ? teamMap.get(match.innings1_team_id) : null;
  const inn2Team = match.innings2_team_id ? teamMap.get(match.innings2_team_id) : null;

  if (overrideWinnerId !== undefined) {
    if (overrideWinnerId === null) {
      return { winnerTeamId: null, summary: "Match Tied / No Result" };
    }
    const winner = teamMap.get(overrideWinnerId);
    if (!winner) return { winnerTeamId: overrideWinnerId, summary: "Match Completed" };

    if (match.innings1_team_id === overrideWinnerId) {
      const margin = Math.max(0, match.innings1_runs - match.innings2_runs);
      return {
        winnerTeamId: overrideWinnerId,
        summary:
          margin > 0
            ? `${winner.name} won by ${margin} run${margin === 1 ? "" : "s"}`
            : `${winner.name} declared winner`,
      };
    }
    if (match.innings2_team_id === overrideWinnerId) {
      const wicketsLeft = Math.max(1, 10 - match.innings2_wickets);
      const ballsLeft = Math.max(0, match.overs_limit * 6 - match.innings2_balls);
      return {
        winnerTeamId: overrideWinnerId,
        summary: `${winner.name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}${
          ballsLeft > 0 ? ` (${ballsLeft} ball${ballsLeft === 1 ? "" : "s"} left)` : ""
        }`,
      };
    }
    return { winnerTeamId: overrideWinnerId, summary: `${winner.name} won the match` };
  }

  if (match.innings1_runs > match.innings2_runs && inn1Team) {
    const margin = match.innings1_runs - match.innings2_runs;
    return {
      winnerTeamId: inn1Team.id,
      summary: `${inn1Team.name} won by ${margin} run${margin === 1 ? "" : "s"}`,
    };
  }
  if (match.innings2_runs > match.innings1_runs && inn2Team) {
    const wicketsLeft = Math.max(1, 10 - match.innings2_wickets);
    const ballsLeft = Math.max(0, match.overs_limit * 6 - match.innings2_balls);
    return {
      winnerTeamId: inn2Team.id,
      summary: `${inn2Team.name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}${
        ballsLeft > 0 ? ` (${ballsLeft} ball${ballsLeft === 1 ? "" : "s"} left)` : ""
      }`,
    };
  }
  return { winnerTeamId: null, summary: "Match Tied" };
}

export type MatchDecisionReason =
  | "COMPLETED"
  | "WINNER_DECLARED"
  | "TARGET_CHASED"
  | "DEFENDING_WIN"
  | null;

export interface MatchDecisionInput {
  status?: string | null;
  winner_team_id?: string | null;
  winnerTeamId?: string | null;
  current_innings?: number | null;
  target_runs?: number | null;
  innings1_team_id?: string | null;
  innings1_runs?: number | null;
  innings1_balls?: number | null;
  innings2_team_id?: string | null;
  innings2_runs?: number | null;
  innings2_wickets?: number | null;
  innings2_balls?: number | null;
  batting_team_id?: string | null;
  bowling_team_id?: string | null;
  overs_limit?: number | null;
  result_summary?: string | null;
  is_super_over?: boolean | null;
  isSuperOver?: boolean | null;
}

export interface MatchDecisionInfo {
  decided: boolean;
  reason: MatchDecisionReason;
  winnerTeamId: string | null;
  summary: string;
}

/**
 * Shared hard-lock decision check used by the Match Controller UI, scoring API,
 * and mirrored in the PostgreSQL delivery trigger.
 *
 * Returns true once a match is decided via:
 *  - status === 'COMPLETED' (case-insensitive)
 *  - explicit winner_team_id / winnerTeamId
 *  - 2nd-innings target completion (chasing runs >= target)
 *  - 2nd-innings completion (all out or overs exhausted) with defending team ahead
 *
 * When Super Over is explicitly active (is_super_over / options.superOverActive)
 * and the match is not COMPLETED, scoring remains unlocked.
 */
export function getMatchDecisionInfo(
  match: MatchDecisionInput | null | undefined,
  options?: {
    superOverActive?: boolean;
    teamMap?: Map<string, TeamRecord>;
  }
): MatchDecisionInfo {
  if (!match) {
    return { decided: false, reason: null, winnerTeamId: null, summary: "" };
  }

  const normalizedStatus = String(match.status || "").trim().toLowerCase();
  const superOverActive = Boolean(
    options?.superOverActive ?? match.is_super_over ?? match.isSuperOver
  );
  const explicitWinnerId = match.winner_team_id ?? match.winnerTeamId ?? null;
  const teamMap = options?.teamMap;
  const resolveName = (id: string | null | undefined, fallback: string) =>
    (id && teamMap?.get(id)?.name) || fallback;

  if (normalizedStatus === "completed") {
    return {
      decided: true,
      reason: "COMPLETED",
      winnerTeamId: explicitWinnerId,
      summary:
        match.result_summary?.trim() ||
        (explicitWinnerId
          ? `${resolveName(explicitWinnerId, "Winning Team")} won the match`
          : "Match Completed"),
    };
  }

  // When Super Over is explicitly active on an in-progress match, allow scoring.
  if (superOverActive) {
    return { decided: false, reason: null, winnerTeamId: null, summary: "" };
  }

  if (explicitWinnerId) {
    return {
      decided: true,
      reason: "WINNER_DECLARED",
      winnerTeamId: explicitWinnerId,
      summary:
        match.result_summary?.trim() ||
        `${resolveName(explicitWinnerId, "Winning Team")} won the match`,
    };
  }

  const innings = match.current_innings ?? 1;
  if (innings === 2) {
    const inn1Runs = Math.max(0, Number(match.innings1_runs ?? 0));
    const inn2Runs = Math.max(0, Number(match.innings2_runs ?? 0));
    const inn2Wickets = Math.max(0, Number(match.innings2_wickets ?? 0));
    const inn2Balls = Math.max(0, Number(match.innings2_balls ?? 0));
    const oversLimit = Math.max(1, Number(match.overs_limit ?? 20));
    const maxBalls = oversLimit * 6;
    const target =
      match.target_runs !== null && match.target_runs !== undefined
        ? Number(match.target_runs)
        : inn1Runs > 0 || Number(match.innings1_balls ?? 0) > 0
          ? inn1Runs + 1
          : null;

    if (target !== null && target > 0 && inn2Runs >= target) {
      const winnerId = match.innings2_team_id || match.batting_team_id || null;
      const wicketsLeft = Math.max(1, 10 - inn2Wickets);
      const ballsLeft = Math.max(0, maxBalls - inn2Balls);
      const winnerName = resolveName(winnerId, "Chasing Team");
      return {
        decided: true,
        reason: "TARGET_CHASED",
        winnerTeamId: winnerId,
        summary: `${winnerName} won by ${wicketsLeft} wicket${
          wicketsLeft === 1 ? "" : "s"
        }${
          ballsLeft > 0
            ? ` (${ballsLeft} ball${ballsLeft === 1 ? "" : "s"} left)`
            : ""
        }`,
      };
    }

    const chaseExhausted = inn2Wickets >= 10 || inn2Balls >= maxBalls;
    if (chaseExhausted && inn2Runs < inn1Runs) {
      const winnerId = match.innings1_team_id || match.bowling_team_id || null;
      const margin = Math.max(1, inn1Runs - inn2Runs);
      const winnerName = resolveName(winnerId, "Defending Team");
      return {
        decided: true,
        reason: "DEFENDING_WIN",
        winnerTeamId: winnerId,
        summary: `${winnerName} won by ${margin} run${margin === 1 ? "" : "s"}`,
      };
    }
  }

  return { decided: false, reason: null, winnerTeamId: null, summary: "" };
}

export function isMatchDecided(
  match: MatchDecisionInput | null | undefined,
  options?: { superOverActive?: boolean }
): boolean {
  return getMatchDecisionInfo(match, options).decided;
}

/**
 * Computes Net Run Rate (NRR) for a team:
 * NRR = (Runs Scored / Overs Faced) - (Runs Conceded / Overs Bowled)
 */
export function calculateNetRunRate(
  runsScored: number,
  oversFacedBalls: number,
  runsConceded: number,
  oversBowledBalls: number
): number {
  const rateFor = oversFacedBalls > 0 ? runsScored / (oversFacedBalls / 6) : 0;
  const rateAgainst = oversBowledBalls > 0 ? runsConceded / (oversBowledBalls / 6) : 0;
  return Number((rateFor - rateAgainst).toFixed(3));
}

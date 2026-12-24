import { formatOvers } from "@/lib/scoring";
import { formatDateTimeIST } from "@/lib/date-ist";
import type {
  MatchRecord,
  PlayerRecord,
  TeamRecord,
  WhatsAppAlertConfig,
} from "@/types";

const DEFAULT_LIVE_SCOREBOARD_URL =
  "https://cricscore.cricscore-live.workers.dev/";

export function defaultWhatsAppConfig(): WhatsAppAlertConfig {
  return {
    id: 1,
    enabled: true,
    community_name: "CricScore Community",
    public_live_url: DEFAULT_LIVE_SCOREBOARD_URL,
    notify_next_match: true,
    notify_toss_result: true,
    notify_match_completed: true,
    include_next_match_after_result: true,
    updated_at: new Date().toISOString(),
  };
}

function resolveLiveUrl(cfg: WhatsAppAlertConfig): string {
  const custom = cfg.public_live_url?.trim();
  if (custom && !custom.includes("localhost:3000")) return custom;
  return DEFAULT_LIVE_SCOREBOARD_URL;
}

function formatMatchDateTime(iso: string): string {
  try {
    return formatDateTimeIST(iso, { short: true });
  } catch {
    return iso;
  }
}

export function formatNextMatchAlert(params: {
  tournamentName: string;
  match: MatchRecord;
  teamA?: TeamRecord | null;
  teamB?: TeamRecord | null;
  config: WhatsAppAlertConfig;
}): { headline: string; text: string } {
  const nameA = params.teamA?.name || "Team A";
  const nameB = params.teamB?.name || "Team B";
  const headline = `Next Match: ${nameA} vs ${nameB}`;
  const liveUrl = resolveLiveUrl(params.config);

  const lines = [
    `*NEXT MATCH ALERT*`,
    `*${params.tournamentName}*`,
    ``,
    `*Match:* ${params.match.title}`,
    `*Teams:* ${nameA} vs ${nameB}`,
    `*Format:* ${params.match.overs_limit} Overs`,
    `*Venue:* ${params.match.venue}`,
    `*Schedule:* ${formatMatchDateTime(params.match.scheduled_at)}`,
    ``,
    `Live Scoreboard: ${liveUrl}`,
  ];

  return { headline, text: lines.join("\n") };
}

export function formatTossResultAlert(params: {
  tournamentName: string;
  match: MatchRecord;
  teamA?: TeamRecord | null;
  teamB?: TeamRecord | null;
  tossWinner?: TeamRecord | null;
  battingFirst?: TeamRecord | null;
  config: WhatsAppAlertConfig;
}): { headline: string; text: string } {
  const nameA = params.teamA?.name || "Team A";
  const nameB = params.teamB?.name || "Team B";
  const winnerName = params.tossWinner?.name || nameA;
  const decision = params.match.toss_decision || "BAT";
  const battingName = params.battingFirst?.name || winnerName;
  const headline = `Toss: ${winnerName} won and elected to ${decision}`;
  const liveUrl = resolveLiveUrl(params.config);

  const lines = [
    `*TOSS RESULT UPDATE*`,
    `*${params.tournamentName}*`,
    ``,
    `*Match:* ${params.match.title}`,
    `*Teams:* ${nameA} vs ${nameB}`,
    `*Toss:* ${winnerName} won the toss and elected to ${decision}`,
    `*Batting First:* ${battingName}`,
    `*Venue:* ${params.match.venue}`,
    ``,
    `Watch Ball-by-Ball Live: ${liveUrl}`,
  ];

  return { headline, text: lines.join("\n") };
}

export function formatMatchCompletedAlert(params: {
  tournamentName: string;
  match: MatchRecord;
  inn1Team?: TeamRecord | null;
  inn2Team?: TeamRecord | null;
  winnerTeam?: TeamRecord | null;
  manOfTheMatch?: PlayerRecord | null;
  motmStatLine?: string | null;
  nextMatch?: {
    match: MatchRecord;
    teamA?: TeamRecord | null;
    teamB?: TeamRecord | null;
  } | null;
  config: WhatsAppAlertConfig;
}): { headline: string; text: string } {
  const inn1Name = params.inn1Team?.name || "Team 1";
  const inn2Name = params.inn2Team?.name || "Team 2";
  const resultText =
    params.match.result_summary ||
    (params.winnerTeam ? `${params.winnerTeam.name} won the match` : "Match Completed");
  const motmText = params.manOfTheMatch
    ? params.motmStatLine
      ? `${params.manOfTheMatch.name} (${params.motmStatLine})`
      : params.manOfTheMatch.name
    : "To be announced";
  const headline = `Result: ${resultText}`;
  const liveUrl = resolveLiveUrl(params.config);

  const lines = [
    `*MATCH RESULT & MAN OF THE MATCH*`,
    `*${params.tournamentName}*`,
    ``,
    `*Match:* ${params.match.title}`,
    `*1st Innings:* ${inn1Name} - ${params.match.innings1_runs}/${params.match.innings1_wickets} (${formatOvers(params.match.innings1_balls)} ov)`,
    `*2nd Innings:* ${inn2Name} - ${params.match.innings2_runs}/${params.match.innings2_wickets} (${formatOvers(params.match.innings2_balls)} ov)`,
    `*Result:* ${resultText}`,
    `*Man of the Match:* ${motmText}`,
  ];

  if (params.config.include_next_match_after_result && params.nextMatch) {
    const nA = params.nextMatch.teamA?.name || "Team A";
    const nB = params.nextMatch.teamB?.name || "Team B";
    lines.push(
      ``,
      `*UP NEXT:* ${params.nextMatch.match.title}`,
      `${nA} vs ${nB} | ${params.nextMatch.match.venue} | ${formatMatchDateTime(params.nextMatch.match.scheduled_at)}`
    );
  }

  lines.push(``, `Full Scorecard & Standings: ${liveUrl}`);

  return { headline, text: lines.join("\n") };
}

export function formatBreakAlert(params: {
  tournamentName: string;
  breakType: "BREAK" | "TEA_BREAK" | "LUNCH_BREAK";
  resumeNote?: string | null;
  nextMatch?: {
    match: MatchRecord;
    teamA?: TeamRecord | null;
    teamB?: TeamRecord | null;
  } | null;
  config: WhatsAppAlertConfig;
}): { headline: string; text: string } {
  const title =
    params.breakType === "LUNCH_BREAK"
      ? "LUNCH BREAK"
      : params.breakType === "TEA_BREAK"
        ? "TEA BREAK"
        : "MATCH BREAK";
  const headline =
    params.breakType === "LUNCH_BREAK"
      ? "Lunch Break Announcement"
      : params.breakType === "TEA_BREAK"
        ? "Tea Break Announcement"
        : "Break Announcement";
  const bodyLine =
    params.breakType === "LUNCH_BREAK"
      ? "Play is currently paused for the scheduled Lunch Break."
      : params.breakType === "TEA_BREAK"
        ? "Play is currently paused for the scheduled Tea Break."
        : "Play is currently paused for a break.";
  const liveUrl = resolveLiveUrl(params.config);

  const lines = [
    `*${title} UPDATE*`,
    `*${params.tournamentName}*`,
    ``,
    bodyLine,
  ];

  if (params.resumeNote?.trim()) {
    lines.push(`*Resume:* ${params.resumeNote.trim()}`);
  }

  if (params.nextMatch) {
    const nA = params.nextMatch.teamA?.name || "Team A";
    const nB = params.nextMatch.teamB?.name || "Team B";
    lines.push(
      ``,
      `*Up Next:* ${params.nextMatch.match.title}`,
      `${nA} vs ${nB} | ${params.nextMatch.match.venue}`
    );
  }

  lines.push(``, `Live Scoreboard: ${liveUrl}`);

  return { headline, text: lines.join("\n") };
}

export function formatTestAlert(params: {
  tournamentName: string;
  config: WhatsAppAlertConfig;
}): { headline: string; text: string } {
  const liveUrl = resolveLiveUrl(params.config);
  const lines = [
    `*${params.tournamentName}*`,
    ``,
    `Active triggers: Next Match, Toss Result, Final Winner, and Man of the Match.`,
    ``,
    `Live Broadcast: ${liveUrl}`,
  ];
  return {
    headline: "Test WhatsApp Community Alert",
    text: lines.join("\n"),
  };
}

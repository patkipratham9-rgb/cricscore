"use client";

import { useEffect, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  ChevronDown,
  ChevronUp,
  MapPin,
  Sparkles,
  Trophy,
} from "lucide-react";
import {
  BroadcastEventFX,
  type BroadcastEventPayload,
} from "@/components/BroadcastEventFX";
import { MatchDetailsPanel } from "@/components/MatchDetailsPanel";
import { TeamLogo } from "@/components/TeamLogo";
import { playNoBallSiren, stopActiveSiren } from "@/lib/audio/siren";
import type { BallEventRecord, MatchRecord, PlayerRecord, TeamRecord } from "@/types";
import {
  calculateRequiredRunRate,
  calculateRunRate,
  computeInningsPlayerStats,
  formatOvers,
} from "@/lib/scoring";

interface LiveMatchCardProps {
  match: MatchRecord;
  teams: TeamRecord[];
  players: PlayerRecord[];
  recentBalls: BallEventRecord[];
  highlightTeamId?: string | null;
  teamAccentColor?: string | null;
  compact?: boolean;
  defaultDetailsOpen?: boolean;
}

export function LiveMatchCard({
  match,
  teams,
  players,
  recentBalls,
  highlightTeamId,
  teamAccentColor,
  compact = false,
  defaultDetailsOpen = false,
}: LiveMatchCardProps) {
  const [activeFx, setActiveFx] = useState<BroadcastEventPayload | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(defaultDetailsOpen);
  const lastBallIdRef = useRef<string | null>(null);
  const fxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (defaultDetailsOpen) {
      setDetailsOpen(true);
    }
  }, [defaultDetailsOpen, match.id]);

  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const playerMap = new Map(players.map((p) => [p.id, p]));

  const teamA = teamMap.get(match.team_a_id);
  const teamB = teamMap.get(match.team_b_id);
  const inn1TeamId =
    match.innings1_team_id || match.batting_team_id || match.team_a_id;
  const inn2TeamId =
    match.innings2_team_id ||
    (inn1TeamId === match.team_a_id ? match.team_b_id : match.team_a_id);
  const inn1Team = teamMap.get(inn1TeamId) || teamA;
  const inn2Team = teamMap.get(inn2TeamId) || teamB;
  const tossWinner = match.toss_winner_team_id
    ? teamMap.get(match.toss_winner_team_id)
    : null;
  const battingTeam = match.batting_team_id
    ? teamMap.get(match.batting_team_id)
    : inn1Team;
  const bowlingTeam = match.bowling_team_id
    ? teamMap.get(match.bowling_team_id)
    : inn2Team;
  const playerOfMatch = match.player_of_match_id
    ? playerMap.get(match.player_of_match_id)
    : null;
  const winnerTeam = match.winner_team_id
    ? teamMap.get(match.winner_team_id) || null
    : null;
  const isCompleted = match.status === "COMPLETED";
  const isUpcoming = match.status === "UPCOMING";

  const isInn1 = match.current_innings === 1;
  const currentRuns = isInn1 ? match.innings1_runs : match.innings2_runs;
  const currentWickets = isInn1 ? match.innings1_wickets : match.innings2_wickets;
  const currentBalls = isInn1 ? match.innings1_balls : match.innings2_balls;

  // For COMPLETED matches, highlight the winning team's score (or Innings 1 on a tie)
  const winnerBattedFirst = Boolean(winnerTeam && winnerTeam.id === inn1TeamId);
  const heroTeam = isCompleted
    ? winnerTeam || inn1Team
    : isUpcoming
      ? teamA
      : battingTeam;
  const heroOpponent = isCompleted
    ? winnerTeam
      ? winnerTeam.id === inn1TeamId
        ? inn2Team
        : inn1Team
      : inn2Team
    : isUpcoming
      ? teamB
      : bowlingTeam;
  const heroRuns = isCompleted
    ? winnerTeam
      ? winnerBattedFirst
        ? match.innings1_runs
        : match.innings2_runs
      : match.innings1_runs
    : currentRuns;
  const heroWickets = isCompleted
    ? winnerTeam
      ? winnerBattedFirst
        ? match.innings1_wickets
        : match.innings2_wickets
      : match.innings1_wickets
    : currentWickets;
  const heroBalls = isCompleted
    ? winnerTeam
      ? winnerBattedFirst
        ? match.innings1_balls
        : match.innings2_balls
      : match.innings1_balls
    : currentBalls;
  const heroRunRate = calculateRunRate(heroRuns, heroBalls);

  const crr = calculateRunRate(currentRuns, currentBalls);
  const rrr = !isInn1
    ? calculateRequiredRunRate(
        match.target_runs,
        currentRuns,
        currentBalls,
        match.overs_limit
      )
    : null;

  const striker = match.striker_player_id
    ? playerMap.get(match.striker_player_id)
    : null;
  const nonStriker = match.non_striker_player_id
    ? playerMap.get(match.non_striker_player_id)
    : null;
  const bowler = match.current_bowler_id
    ? playerMap.get(match.current_bowler_id)
    : null;

  // Exact per-match / current-innings stats (always matches live scoreboard 1:1)
  const currentInningsBalls = recentBalls.filter(
    (b) => b.innings_number === match.current_innings
  );
  const inningsStats = computeInningsPlayerStats(
    recentBalls,
    match.current_innings
  );
  const strikerStat = striker ? inningsStats.batting[striker.id] : null;
  const nonStrikerStat = nonStriker ? inningsStats.batting[nonStriker.id] : null;
  const bowlerStat = bowler ? inningsStats.bowling[bowler.id] : null;

  function triggerFx(payload: BroadcastEventPayload) {
    if (fxTimerRef.current) clearTimeout(fxTimerRef.current);
    stopActiveSiren();

    const durationMs = payload.type === "NO_BALL" ? 5050 : 3150;
    if (payload.type === "NO_BALL") {
      playNoBallSiren(5);
    }

    setActiveFx(payload);
    fxTimerRef.current = setTimeout(() => {
      setActiveFx(null);
    }, durationMs);
  }

  // Automatically trigger Broadcast FX on live 4's, 6's, Wickets, Wide, No Ball & Bye with active player names!
  useEffect(() => {
    const latest = recentBalls[recentBalls.length - 1];
    if (!latest) return;
    if (lastBallIdRef.current === latest.id) return;

    const isInitialMount = lastBallIdRef.current === null;
    lastBallIdRef.current = latest.id;
    if (match.status === "COMPLETED") return;

    const lookupPlayer = (id: string | null) =>
      id ? players.find((p) => p.id === id) || null : null;

    const eventStats = computeInningsPlayerStats(
      recentBalls,
      latest.innings_number
    );
    const batterId = latest.is_wicket
      ? latest.dismissed_player_id || latest.striker_id
      : latest.striker_id;
    const batterObj = lookupPlayer(batterId);
    const bowlerObj = lookupPlayer(latest.bowler_id);
    const batterName = batterObj?.name || "Batter";
    const bowlerName = bowlerObj?.name || "Bowler";
    const bStat = batterId ? eventStats.batting[batterId] : null;
    const bowlStat = latest.bowler_id ? eventStats.bowling[latest.bowler_id] : null;
    const batterFig = bStat ? `${bStat.runs} (${bStat.balls})` : undefined;
    const bowlerFig = bowlStat
      ? `${bowlStat.wickets}/${bowlStat.runsConceded} (${formatOvers(bowlStat.legalBalls)} ov)`
      : undefined;

    if (latest.is_wicket) {
      const dismissal = latest.wicket_type || "OUT";
      const isRunOut = dismissal === "RUN_OUT";
      triggerFx({
        id: `${latest.id}-${Date.now()}`,
        type: "WICKET",
        badge: `WICKET · ${dismissal.replace("_", " ")}`,
        headline: isRunOut
          ? `${batterName.toUpperCase()} RUN OUT!`
          : `${bowlerName.toUpperCase()} DISMISSES ${batterName.toUpperCase()}!`,
        subline: latest.commentary,
        primaryPlayer: {
          roleLabel: "OUT",
          name: batterName,
          stat: batterFig,
        },
        secondaryPlayer: {
          roleLabel: isRunOut ? "BOWLER" : "WICKET BY",
          name: bowlerName,
          stat: bowlerFig,
        },
      });
    } else if (latest.extra_type === "NO_BALL" && !isInitialMount) {
      triggerFx({
        id: `${latest.id}-${Date.now()}`,
        type: "NO_BALL",
        badge: `NO BALL · +${latest.runs_off_bat + latest.extra_runs} · FREE HIT!`,
        headline: `NO BALL BY ${bowlerName.toUpperCase()} · FREE HIT FOR ${batterName.toUpperCase()}`,
        subline: latest.commentary,
        primaryPlayer: {
          roleLabel: "BOWLER",
          name: bowlerName,
          stat: bowlerFig,
        },
        secondaryPlayer: {
          roleLabel: "FREE HIT",
          name: batterName,
          stat: batterFig,
        },
      });
    } else if (latest.extra_type === "WIDE" && !isInitialMount) {
      triggerFx({
        id: `${latest.id}-${Date.now()}`,
        type: "WIDE",
        badge: `WIDE · +${latest.extra_runs} EXTRA`,
        headline: `WIDE BOWLED BY ${bowlerName.toUpperCase()}`,
        subline: latest.commentary,
        primaryPlayer: {
          roleLabel: "BOWLER",
          name: bowlerName,
          stat: bowlerFig,
        },
        secondaryPlayer: {
          roleLabel: "BATTER",
          name: batterName,
          stat: batterFig,
        },
      });
    } else if (
      (latest.extra_type === "BYE" || latest.extra_type === "LEG_BYE") &&
      !isInitialMount
    ) {
      const label = latest.extra_type === "LEG_BYE" ? "LEG BYE" : "BYE";
      triggerFx({
        id: `${latest.id}-${Date.now()}`,
        type: "BYE",
        badge: `${label} · +${latest.extra_runs} RUN${latest.extra_runs > 1 ? "S" : ""}`,
        headline: `${label} (+${latest.extra_runs}) · ${batterName.toUpperCase()}`,
        subline: latest.commentary,
        primaryPlayer: {
          roleLabel: "BATTER",
          name: batterName,
          stat: batterFig,
        },
        secondaryPlayer: {
          roleLabel: "BOWLER",
          name: bowlerName,
        },
      });
    } else if (latest.runs_off_bat === 6) {
      triggerFx({
        id: `${latest.id}-${Date.now()}`,
        type: "SIX",
        badge: "MAXIMUM · 6 RUNS",
        headline: `${batterName.toUpperCase()} SMASHES A SIX!`,
        subline: latest.commentary,
        primaryPlayer: {
          roleLabel: "SCORED 6",
          name: batterName,
          stat: batterFig,
        },
        secondaryPlayer: {
          roleLabel: "OFF BOWLER",
          name: bowlerName,
        },
      });
    } else if (latest.runs_off_bat === 4 && !isInitialMount) {
      triggerFx({
        id: `${latest.id}-${Date.now()}`,
        type: "FOUR",
        badge: "BOUNDARY · 4 RUNS",
        headline: `${batterName.toUpperCase()} HITS A FOUR!`,
        subline: latest.commentary,
        primaryPlayer: {
          roleLabel: "SCORED 4",
          name: batterName,
          stat: batterFig,
        },
        secondaryPlayer: {
          roleLabel: "OFF BOWLER",
          name: bowlerName,
        },
      });
    }
  }, [recentBalls, players, match.status]);

  useEffect(() => {
    return () => {
      if (fxTimerRef.current) clearTimeout(fxTimerRef.current);
      stopActiveSiren();
    };
  }, []);

  const statusBadgeStyle: Record<string, string> = {
    LIVE: "border-[#F97316]/80 bg-[#F97316]/20 text-[#F97316] shadow-glow-orange",
    TOSS: "border-[#F97316]/60 bg-[#F97316]/15 text-orange-300",
    INNINGS_BREAK: "border-[#2563EB]/60 bg-[#2563EB]/20 text-blue-300",
    COMPLETED: "border-[#10B981]/60 bg-[#10B981]/15 text-[#10B981]",
    UPCOMING: "border-[#2563EB]/50 bg-[#2563EB]/15 text-blue-300",
    ABANDONED: "border-[#1F2937] bg-[#090D16] text-slate-400",
  };

  function renderBallChip(b: BallEventRecord) {
    if (b.is_wicket) {
      return {
        label: "W",
        cls: "border-[#EF4444] bg-[#EF4444]/25 text-white font-black shadow-glow-crimson",
      };
    }
    if (b.extra_type === "WIDE") {
      return {
        label: `${b.extra_runs}Wd`,
        cls: "border-[#2563EB]/70 bg-[#2563EB]/20 text-blue-200",
      };
    }
    if (b.extra_type === "NO_BALL") {
      return {
        label: `${b.runs_off_bat + b.extra_runs}Nb`,
        cls: "border-[#F97316]/70 bg-[#F97316]/20 text-orange-200",
      };
    }
    if (b.extra_type === "BYE" || b.extra_type === "LEG_BYE") {
      return {
        label: `${b.extra_runs}${b.extra_type === "LEG_BYE" ? "Lb" : "B"}`,
        cls: "border-[#1F2937] bg-[#090D16] text-slate-200 font-bold",
      };
    }
    if (b.runs_off_bat === 6) {
      return {
        label: "6",
        cls: "border-[#10B981] bg-[#10B981] text-slate-950 font-black shadow-glow-emerald",
      };
    }
    if (b.runs_off_bat === 4) {
      return {
        label: "4",
        cls: "border-[#10B981]/80 bg-[#10B981]/20 text-[#10B981] font-black",
      };
    }
    return {
      label: String(b.runs_off_bat + b.extra_runs),
      cls: "border-[#1F2937] bg-[#090D16] text-slate-200",
    };
  }

  const effectiveAccent = teamAccentColor || "#2563EB";

  return (
    <div
      className="broadcast-card relative overflow-hidden p-5 sm:p-6"
      style={
        teamAccentColor
          ? {
              borderColor: `${teamAccentColor}66`,
              boxShadow: `0 0 36px -12px ${teamAccentColor}55`,
            }
          : undefined
      }
    >
      {/* Broadcast Event Animation Overlay */}
      <BroadcastEventFX event={activeFx} />

      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-1.5"
        style={{
          background: teamAccentColor
            ? `linear-gradient(90deg, ${teamAccentColor} 0%, #2563EB 60%, #10B981 100%)`
            : "linear-gradient(90deg, #2563EB 0%, #F97316 55%, #10B981 100%)",
        }}
      />

      {/* Top Metadata Strip + Interactive Broadcast FX Preview Triggers */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] pb-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-[11px] font-black uppercase tracking-widest ${
              statusBadgeStyle[match.status] || statusBadgeStyle.UPCOMING
            }`}
          >
            {match.status === "LIVE" && (
              <span className="h-2 w-2 animate-ping rounded-full bg-[#F97316]" />
            )}
            {match.status.replace("_", " ")}
          </span>
          <span className="font-display text-xs font-bold uppercase tracking-wider text-white">
            {match.title}
          </span>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-400">
          <MapPin className="h-3.5 w-3.5 text-[#2563EB]" />
          <span>{match.venue}</span>
        </div>
      </div>

      {/* Main Broadcast Scoreboard */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-center">
        {/* Teams + Score */}
        <div className="lg:col-span-7">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {/* Hero Team (Winner on Completed, Matchup on Upcoming, Batting Team on Live) */}
            <div className="flex items-center gap-3.5">
              <TeamLogo
                name={heroTeam?.name || "Team A"}
                shortCode={heroTeam?.short_code || "T1"}
                logoUrl={heroTeam?.logo_url}
                primaryColor={teamAccentColor || heroTeam?.primary_color || "#2563EB"}
                size="xl"
                className="border-2 shadow-lg"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg font-bold tracking-tight text-white sm:text-xl">
                    {isCompleted && !winnerTeam
                      ? `${inn1Team?.short_code || "T1"} vs ${inn2Team?.short_code || "T2"}`
                      : heroTeam?.name || "Team A"}
                  </h2>
                  {isCompleted && winnerTeam && (
                    <span className="rounded border border-[#10B981]/60 bg-[#10B981]/20 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#10B981]">
                      WINNER
                    </span>
                  )}
                  {isCompleted && !winnerTeam && (
                    <span className="rounded border border-[#F97316]/60 bg-[#F97316]/20 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#F97316]">
                      TIED
                    </span>
                  )}
                  {highlightTeamId === heroTeam?.id && (
                    <span
                      className="rounded border px-1.5 py-0.5 text-[10px] font-bold"
                      style={{
                        borderColor: `${effectiveAccent}80`,
                        backgroundColor: `${effectiveAccent}24`,
                        color: "#FFFFFF",
                      }}
                    >
                      YOUR TEAM
                    </span>
                  )}
                </div>
                <p className="text-xs font-medium text-slate-400">
                  {isCompleted ? (
                    winnerTeam ? (
                      <>
                        Final Result · Defeated{" "}
                        <span className="font-bold text-slate-200">
                          {heroOpponent?.name || "Opponent"}
                        </span>
                      </>
                    ) : (
                      <>
                        Final Result ·{" "}
                        <span className="font-bold text-slate-200">
                          {inn1Team?.name} vs {inn2Team?.name}
                        </span>
                      </>
                    )
                  ) : isUpcoming ? (
                    <>
                      Scheduled vs{" "}
                      <span className="font-bold text-slate-200">
                        {heroOpponent?.name || "Team B"}
                      </span>
                    </>
                  ) : (
                    <>
                      Innings {match.current_innings} · Batting vs{" "}
                      <span className="font-bold text-slate-200">
                        {bowlingTeam?.name || "Team B"}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Big Score */}
            <div
              className="rounded-xl border bg-[#090D16] px-4 py-2.5 text-left sm:text-right"
              style={{
                borderColor: teamAccentColor ? `${teamAccentColor}80` : "#1F2937",
              }}
            >
              <div className="font-mono text-3xl font-extrabold tracking-tight text-white tabular-nums sm:text-4xl">
                {heroRuns}/{heroWickets}
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-xs font-semibold text-slate-400 sm:justify-end">
                <span className="font-mono text-[#2563EB] tabular-nums">
                  ({formatOvers(heroBalls)} / {match.overs_limit} ov)
                </span>
                <span>·</span>
                <span className="font-mono text-[#10B981] tabular-nums">
                  {isCompleted ? `RR ${heroRunRate}` : `CRR ${crr}`}
                </span>
              </div>
            </div>
          </div>

          {/* 1st Innings Summary / Target Banner */}
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            {tossWinner && match.toss_decision && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F2937] bg-[#090D16] px-3 py-1.5 text-xs text-slate-300">
                <Sparkles className="h-3.5 w-3.5 text-[#F97316]" />
                Toss:{" "}
                <strong className="text-white">{tossWinner.short_code}</strong> won
                &amp; elected to{" "}
                <strong className="text-[#2563EB]">{match.toss_decision}</strong>
              </span>
            )}
            {match.status !== "COMPLETED" &&
              match.current_innings === 2 &&
              match.target_runs && (
              <span className="inline-flex items-center gap-2 rounded-lg border border-[#F97316]/50 bg-[#F97316]/15 px-3 py-1.5 text-xs font-semibold text-orange-100">
                Target:{" "}
                <strong className="font-mono text-[#F97316]">
                  {match.target_runs}
                </strong>
                <span>·</span>
                <span>
                  Need{" "}
                  <strong className="font-mono text-white">
                    {Math.max(0, match.target_runs - match.innings2_runs)}
                  </strong>{" "}
                  off{" "}
                  <strong className="font-mono text-white">
                    {Math.max(0, match.overs_limit * 6 - match.innings2_balls)}
                  </strong>{" "}
                  balls
                </span>
                {rrr && (
                  <>
                    <span>·</span>
                    <span className="font-mono text-[#10B981]">RRR {rrr}</span>
                  </>
                )}
              </span>
            )}
            {match.status === "COMPLETED" && match.result_summary && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#10B981]/50 bg-[#10B981]/15 px-3 py-1.5 text-xs font-bold text-emerald-200">
                <Trophy className="h-3.5 w-3.5 text-[#10B981]" />
                {match.result_summary}
              </span>
            )}
            {match.status === "COMPLETED" && playerOfMatch && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#2563EB]/50 bg-[#2563EB]/15 px-3 py-1.5 text-xs font-semibold text-blue-200">
                Player of the Match:{" "}
                <strong className="text-white">{playerOfMatch.name}</strong>
              </span>
            )}
          </div>
        </div>

        {/* Right HUD: Completed Innings 1 & 2 Summary OR Live Crease Players */}
        {match.status === "COMPLETED" ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:col-span-5">
            <div className="broadcast-panel p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-[#2563EB]">
                1st Innings
              </p>
              <p className="mt-1.5 truncate text-xs font-bold text-white">
                {inn1Team?.name || "Team 1"}
              </p>
              <p className="mt-1 font-mono text-lg font-black text-white tabular-nums">
                {match.innings1_runs}/{match.innings1_wickets}
              </p>
              <p className="font-mono text-[11px] text-[#10B981] tabular-nums">
                {formatOvers(match.innings1_balls)} ov · RR{" "}
                {calculateRunRate(match.innings1_runs, match.innings1_balls)}
              </p>
            </div>

            <div className="broadcast-panel p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-[#F97316]">
                2nd Innings
              </p>
              <p className="mt-1.5 truncate text-xs font-bold text-white">
                {inn2Team?.name || "Team 2"}
              </p>
              <p className="mt-1 font-mono text-lg font-black text-white tabular-nums">
                {match.innings2_runs}/{match.innings2_wickets}
              </p>
              <p className="font-mono text-[11px] text-[#10B981] tabular-nums">
                {formatOvers(match.innings2_balls)} ov · RR{" "}
                {calculateRunRate(match.innings2_runs, match.innings2_balls)}
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:col-span-5">
            <div className="broadcast-panel p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-[#2563EB]">
                At the Crease (Inn {match.current_innings})
              </p>
              <div className="mt-2 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-white">
                    {striker ? `${striker.name} *` : "Awaiting Striker"}
                  </span>
                  {striker && (
                    <span className="font-mono font-bold text-[#10B981] tabular-nums">
                      {strikerStat?.runs ?? 0} ({strikerStat?.balls ?? 0})
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-300">
                    {nonStriker ? nonStriker.name : "Awaiting Non-Striker"}
                  </span>
                  {nonStriker && (
                    <span className="font-mono text-slate-400 tabular-nums">
                      {nonStrikerStat?.runs ?? 0} ({nonStrikerStat?.balls ?? 0})
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="broadcast-panel p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-widest text-[#EF4444]">
                Current Bowler (Inn {match.current_innings})
              </p>
              <div className="mt-2">
                <p className="text-xs font-bold text-white">
                  {bowler ? bowler.name : "Awaiting Bowler"}
                </p>
                {bowler && (
                  <p className="mt-1 font-mono text-xs text-slate-200 tabular-nums">
                    {formatOvers(bowlerStat?.legalBalls ?? 0)} ov ·{" "}
                    <span className="text-[#EF4444]">
                      {bowlerStat?.wickets ?? 0}W
                    </span>{" "}
                    · {bowlerStat?.runsConceded ?? 0}R
                  </p>
                )}
                <p className="mt-1 text-[11px] text-slate-400">
                  {bowlingTeam?.name} Attack
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Ball-by-Ball Recent Timeline (Current Innings Only) */}
      {!compact && (
        <div className="mt-5 border-t border-[#1F2937] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
              <Activity className="h-3.5 w-3.5 text-[#2563EB]" />
              <span>
                {isCompleted
                  ? `Final Deliveries (Inn ${match.current_innings})`
                  : `Recent Deliveries (Inn ${match.current_innings})`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {currentInningsBalls.length === 0 ? (
                <span className="text-xs text-slate-500">
                  Awaiting first ball of Innings {match.current_innings}
                </span>
              ) : (
                currentInningsBalls.slice(-10).map((b) => {
                  const chip = renderBallChip(b);
                  return (
                    <span
                      key={b.id}
                      title={b.commentary}
                      className={`inline-flex h-7 min-w-7 items-center justify-center rounded-md border px-2 font-mono text-xs tabular-nums ${chip.cls}`}
                    >
                      {chip.label}
                    </span>
                  );
                })
              )}
            </div>
          </div>
          {currentInningsBalls.length > 0 && (() => {
            const lastBall = currentInningsBalls[currentInningsBalls.length - 1];
            const lastBatterId = lastBall.is_wicket
              ? lastBall.dismissed_player_id || lastBall.striker_id
              : lastBall.striker_id;
            const lastBatter = lastBatterId ? playerMap.get(lastBatterId) : null;
            const lastBowler = lastBall.bowler_id
              ? playerMap.get(lastBall.bowler_id)
              : null;
            const lastBatterStat = lastBatterId
              ? inningsStats.batting[lastBatterId]
              : null;
            const lastBowlerStat = lastBall.bowler_id
              ? inningsStats.bowling[lastBall.bowler_id]
              : null;
            const isScored = !lastBall.is_wicket && lastBall.runs_off_bat > 0;
            const isExtra =
              !lastBall.is_wicket &&
              lastBall.extra_type !== "NONE" &&
              lastBall.extra_runs > 0;

            return (
              <div
                className={`mt-2.5 flex flex-col gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                  lastBall.is_wicket
                    ? "border-[#EF4444]/60 bg-[#EF4444]/10"
                    : isScored
                      ? "border-[#10B981]/50 bg-[#10B981]/10"
                      : isExtra
                        ? "border-[#F97316]/50 bg-[#F97316]/10"
                        : "border-[#1F2937] bg-[#090D16]"
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  {lastBall.is_wicket ? (
                    <>
                      <span className="rounded bg-[#EF4444] px-2 py-0.5 font-mono text-[10px] font-black uppercase text-white">
                        WICKET · {(lastBall.wicket_type || "OUT").replace("_", " ")}
                      </span>
                      <span className="font-display text-sm font-black text-white">
                        {lastBatter?.name || "Batter"}
                      </span>
                      {lastBatterStat && (
                        <span className="font-mono text-xs font-bold text-red-200 tabular-nums">
                          {lastBatterStat.runs} ({lastBatterStat.balls})
                        </span>
                      )}
                      {lastBowler && (
                        <span className="rounded border border-[#1F2937] bg-[#090D16]/85 px-2 py-0.5 text-[11px] font-semibold text-slate-200">
                          {lastBall.wicket_type === "RUN_OUT" ? "Bowler:" : "Wicket by:"}{" "}
                          <strong className="text-white">{lastBowler.name}</strong>
                          {lastBowlerStat && (
                            <span className="ml-1.5 font-mono text-[#EF4444] tabular-nums">
                              {lastBowlerStat.wickets}/{lastBowlerStat.runsConceded}
                            </span>
                          )}
                        </span>
                      )}
                    </>
                  ) : isScored ? (
                    <>
                      <span className="rounded bg-[#10B981] px-2 py-0.5 font-mono text-[10px] font-black uppercase text-slate-950">
                        +{lastBall.runs_off_bat} RUN
                        {lastBall.runs_off_bat > 1 ? "S" : ""}
                      </span>
                      <span className="font-display text-sm font-black text-white">
                        {lastBatter?.name || "Batter"}
                      </span>
                      {lastBatterStat && (
                        <span className="font-mono text-xs font-bold text-[#10B981] tabular-nums">
                          {lastBatterStat.runs} ({lastBatterStat.balls})
                        </span>
                      )}
                      {lastBowler && (
                        <span className="text-[11px] text-slate-300">
                          off <strong className="text-white">{lastBowler.name}</strong>
                        </span>
                      )}
                    </>
                  ) : isExtra ? (
                    <>
                      <span className="rounded bg-[#F97316] px-2 py-0.5 font-mono text-[10px] font-black uppercase text-slate-950">
                        {lastBall.extra_type.replace("_", " ")} +{lastBall.extra_runs}
                      </span>
                      {lastBowler && (
                        <span className="text-xs text-slate-200">
                          Bowler: <strong className="text-white">{lastBowler.name}</strong>
                        </span>
                      )}
                      {lastBatter && (
                        <span className="text-xs text-slate-300">
                          · Batter: <strong className="text-white">{lastBatter.name}</strong>
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="rounded border border-[#1F2937] bg-[#111827] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-300">
                        DOT BALL
                      </span>
                      {lastBatter && (
                        <span className="font-display text-xs font-bold text-white">
                          {lastBatter.name}
                        </span>
                      )}
                      {lastBowler && (
                        <span className="text-[11px] text-slate-400">
                          vs <strong className="text-slate-200">{lastBowler.name}</strong>
                        </span>
                      )}
                    </>
                  )}
                </div>

                {lastBall.commentary && (
                  <p className="text-xs text-slate-300">
                    <span className="mr-2 font-mono font-bold text-[#F97316]">
                      LAST BALL:
                    </span>
                    {lastBall.commentary}
                  </p>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Expandable Live Match Details Trigger */}
      {!compact && (
        <div className="mt-4 flex items-center justify-between border-t border-[#1F2937] pt-3.5">
          <p className="hidden text-xs text-slate-400 sm:block">
            Inspect full batting &amp; bowling scoreboard, both team rosters, and live Run vs Over graphs
          </p>
          <button
            type="button"
            onClick={() => setDetailsOpen((prev) => !prev)}
            className="broadcast-btn-secondary w-full py-2 text-xs sm:w-auto"
          >
            <BarChart3 className="h-3.5 w-3.5 text-[#2563EB]" />
            <span>
              {detailsOpen
                ? "Hide Match Details"
                : "View Match Details (Scoreboard · Teams · Run/Over Graph)"}
            </span>
            {detailsOpen ? (
              <ChevronUp className="h-4 w-4 text-[#2563EB]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#2563EB]" />
            )}
          </button>
        </div>
      )}

      {!compact && detailsOpen && (
        <MatchDetailsPanel
          key={match.id}
          match={match}
          teams={teams}
          players={players}
          recentBalls={recentBalls}
        />
      )}
    </div>
  );
}

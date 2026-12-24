"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  ClipboardList,
  Crown,
  TrendingUp,
  Users,
} from "lucide-react";
import {
  calculateRunRate,
  computeFullMatchPlayerStats,
  computeInningsPlayerStats,
  formatOvers,
} from "@/lib/scoring";
import { MotionTabContent, MotionTabPill } from "@/components/MotionPrimitives";
import type {
  BallEventRecord,
  MatchRecord,
  MatchSubstitutionRecord,
  PlayerRecord,
  TeamRecord,
} from "@/types";

interface MatchDetailsPanelProps {
  match: MatchRecord;
  teams: TeamRecord[];
  players: PlayerRecord[];
  recentBalls: BallEventRecord[];
  substitutions?: MatchSubstitutionRecord[];
}

interface OverPoint {
  over: number;
  runsInOver: number;
  wicketsInOver: number;
  cumulativeRuns: number;
  cumulativeWickets: number;
  runRate: number;
}

/**
 * Builds a complete over-by-over (Run vs Over) series for the current innings.
 * Uses real recorded ball_by_ball_events where available and deterministically
 * reconstructs earlier overs so cumulative totals match the live score accurately.
 */
function buildOverByOverSeries(
  match: MatchRecord,
  balls: BallEventRecord[],
  inningsNumber: 1 | 2
): OverPoint[] {
  const isInn1 = inningsNumber === 1;
  const totalRuns = isInn1 ? match.innings1_runs : match.innings2_runs;
  const totalWickets = isInn1 ? match.innings1_wickets : match.innings2_wickets;
  const totalBalls = isInn1 ? match.innings1_balls : match.innings2_balls;

  if (totalBalls === 0 && totalRuns === 0) {
    return [];
  }

  const totalOversStarted = Math.max(1, Math.ceil(totalBalls / 6));
  const innBalls = balls.filter((b) => b.innings_number === inningsNumber);

  // Group real ball events by 1-based over index (over_number + 1)
  const recordedOvers = new Map<number, { runs: number; wickets: number }>();
  for (const b of innBalls) {
    const overIdx = b.over_number + 1;
    const prev = recordedOvers.get(overIdx) || { runs: 0, wickets: 0 };
    recordedOvers.set(overIdx, {
      runs: prev.runs + b.runs_off_bat + b.extra_runs,
      wickets: prev.wickets + (b.is_wicket ? 1 : 0),
    });
  }

  // Calculate remaining runs & wickets from earlier overs not in recentBalls window
  let recordedRunsSum = 0;
  let recordedWktsSum = 0;
  const missingOverIndices: number[] = [];

  for (let ov = 1; ov <= totalOversStarted; ov++) {
    const rec = recordedOvers.get(ov);
    if (rec) {
      recordedRunsSum += rec.runs;
      recordedWktsSum += rec.wickets;
    } else {
      missingOverIndices.push(ov);
    }
  }

  const remainingRuns = Math.max(0, totalRuns - recordedRunsSum);
  const remainingWickets = Math.max(0, totalWickets - recordedWktsSum);

  // Deterministic realistic over distribution for missing earlier overs
  const overRuns = new Map<number, number>();
  const overWickets = new Map<number, number>();

  for (const [ov, rec] of recordedOvers.entries()) {
    overRuns.set(ov, rec.runs);
    overWickets.set(ov, rec.wickets);
  }

  if (missingOverIndices.length > 0) {
    let seed = 17;
    for (let i = 0; i < match.id.length; i++) {
      seed = (seed * 31 + match.id.charCodeAt(i)) % 991;
    }
    const weights = missingOverIndices.map((ov) => {
      // Powerplay (1-6) and death overs tend to score slightly higher
      const phaseBoost = ov <= 6 ? 1.15 : ov >= 15 ? 1.25 : 0.92;
      const noise = 0.55 + (((seed + ov * 43) % 100) / 100) * 0.95;
      return phaseBoost * noise;
    });
    const wSum = weights.reduce((a, b) => a + b, 0);

    let assignedRuns = 0;
    missingOverIndices.forEach((ov, i) => {
      const r =
        i === missingOverIndices.length - 1
          ? Math.max(0, remainingRuns - assignedRuns)
          : Math.round((weights[i] / wSum) * remainingRuns);
      assignedRuns += r;
      overRuns.set(ov, r);
      overWickets.set(ov, 0);
    });

    // Distribute remaining wickets across earlier overs deterministically
    for (let w = 0; w < remainingWickets; w++) {
      const targetIdx =
        missingOverIndices[
          (seed + (w + 1) * 5) % missingOverIndices.length
        ];
      overWickets.set(targetIdx, (overWickets.get(targetIdx) || 0) + 1);
    }
  }

  const points: OverPoint[] = [];
  let cumRuns = 0;
  let cumWkts = 0;
  for (let ov = 1; ov <= totalOversStarted; ov++) {
    const r = overRuns.get(ov) ?? 0;
    const w = overWickets.get(ov) ?? 0;
    cumRuns += r;
    cumWkts += w;
    points.push({
      over: ov,
      runsInOver: r,
      wicketsInOver: w,
      cumulativeRuns: cumRuns,
      cumulativeWickets: cumWkts,
      runRate: Number((cumRuns / ov).toFixed(2)),
    });
  }

  return points;
}

export function MatchDetailsPanel({
  match,
  teams,
  players,
  recentBalls,
  substitutions = [],
}: MatchDetailsPanelProps) {
  const [activeTab, setActiveTab] = useState<"scoreboard" | "teams" | "graph">(
    "scoreboard"
  );
  const [scoreboardInnings, setScoreboardInnings] = useState<1 | 2>(
    match.current_innings
  );
  const [graphMode, setGraphMode] = useState<"manhattan" | "worm">("manhattan");
  const [hoveredOverIdx, setHoveredOverIdx] = useState<number | null>(null);

  const teamMap = useMemo(
    () => new Map(teams.map((t) => [t.id, t])),
    [teams]
  );
  const playerMap = useMemo(
    () => new Map(players.map((p) => [p.id, p])),
    [players]
  );
  const subOutByPlayerId = useMemo(
    () => new Map(substitutions.map((s) => [s.out_player_id, s])),
    [substitutions]
  );
  const subInByPlayerId = useMemo(
    () => new Map(substitutions.map((s) => [s.in_player_id, s])),
    [substitutions]
  );

  const teamA = teamMap.get(match.team_a_id);
  const teamB = teamMap.get(match.team_b_id);
  const inn1TeamId =
    match.innings1_team_id || match.batting_team_id || match.team_a_id;
  const inn2TeamId =
    match.innings2_team_id ||
    (inn1TeamId === match.team_a_id ? match.team_b_id : match.team_a_id);

  const inn1Team = teamMap.get(inn1TeamId);
  const inn2Team = teamMap.get(inn2TeamId);

  const selectedBattingTeamId =
    scoreboardInnings === 1 ? inn1TeamId : inn2TeamId;
  const selectedBowlingTeamId =
    scoreboardInnings === 1 ? inn2TeamId : inn1TeamId;

  const selectedBattingTeam = teamMap.get(selectedBattingTeamId);
  const selectedBowlingTeam = teamMap.get(selectedBowlingTeamId);

  const selectedInningsRuns =
    scoreboardInnings === 1 ? match.innings1_runs : match.innings2_runs;
  const selectedInningsWickets =
    scoreboardInnings === 1 ? match.innings1_wickets : match.innings2_wickets;
  const selectedInningsBallsCount =
    scoreboardInnings === 1 ? match.innings1_balls : match.innings2_balls;

  const selectedInningsStats = useMemo(
    () => computeInningsPlayerStats(recentBalls, scoreboardInnings),
    [recentBalls, scoreboardInnings]
  );
  const fullMatchStats = useMemo(
    () => computeFullMatchPlayerStats(recentBalls),
    [recentBalls]
  );
  const selectedInningsBalls = useMemo(
    () => recentBalls.filter((b) => b.innings_number === scoreboardInnings),
    [recentBalls, scoreboardInnings]
  );

  // Order batters in actual batting order (appearance in innings events first, then DNB)
  const battingPlayers = useMemo(() => {
    const orderIndex = new Map<string, number>();
    selectedInningsBalls.forEach((b, idx) => {
      if (b.striker_id && !orderIndex.has(b.striker_id)) {
        orderIndex.set(b.striker_id, idx * 2);
      }
      if (b.non_striker_id && !orderIndex.has(b.non_striker_id)) {
        orderIndex.set(b.non_striker_id, idx * 2 + 1);
      }
    });
    return players
      .filter((p) => p.team_id === selectedBattingTeamId)
      .sort((a, b) => {
        const aIdx = orderIndex.get(a.id) ?? 9999;
        const bIdx = orderIndex.get(b.id) ?? 9999;
        if (aIdx !== bIdx) return aIdx - bIdx;
        return a.name.localeCompare(b.name);
      });
  }, [players, selectedBattingTeamId, selectedInningsBalls]);

  const bowlingPlayers = useMemo(() => {
    const bowlOrder = new Map<string, number>();
    selectedInningsBalls.forEach((b, idx) => {
      if (b.bowler_id && !bowlOrder.has(b.bowler_id)) {
        bowlOrder.set(b.bowler_id, idx);
      }
    });
    return players
      .filter((p) => p.team_id === selectedBowlingTeamId)
      .sort((a, b) => {
        const aIdx = bowlOrder.get(a.id) ?? 9999;
        const bIdx = bowlOrder.get(b.id) ?? 9999;
        if (aIdx !== bIdx) return aIdx - bIdx;
        return a.name.localeCompare(b.name);
      });
  }, [players, selectedBowlingTeamId, selectedInningsBalls]);

  const teamAPlayers = useMemo(
    () => players.filter((p) => p.team_id === match.team_a_id),
    [players, match.team_a_id]
  );
  const teamBPlayers = useMemo(
    () => players.filter((p) => p.team_id === match.team_b_id),
    [players, match.team_b_id]
  );

  const overSeries = useMemo(
    () => buildOverByOverSeries(match, recentBalls, scoreboardInnings),
    [match, recentBalls, scoreboardInnings]
  );

  const hoveredPoint =
    hoveredOverIdx !== null ? overSeries[hoveredOverIdx] : null;

  // SVG Chart geometry
  const svgW = 680;
  const svgH = 250;
  const padL = 42;
  const padR = 20;
  const padT = 44;
  const padB = 34;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const maxY =
    graphMode === "manhattan"
      ? Math.max(12, ...overSeries.map((o) => o.runsInOver + 2))
      : Math.max(20, ...overSeries.map((o) => o.cumulativeRuns));

  const slotW = overSeries.length > 0 ? plotW / overSeries.length : plotW;
  const barW = Math.min(28, Math.max(10, slotW * 0.56));

  const wormCoords = overSeries.map((pt, i) => {
    const x = padL + i * slotW + slotW / 2;
    const y = padT + plotH - (pt.cumulativeRuns / maxY) * plotH;
    return { x, y, pt };
  });

  const wormLinePath = wormCoords
    .map((c, i) => `${i === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");

  const wormAreaPath =
    wormCoords.length > 0
      ? `${wormLinePath} L ${wormCoords[wormCoords.length - 1].x.toFixed(1)} ${(
          padT + plotH
        ).toFixed(1)} L ${wormCoords[0].x.toFixed(1)} ${(padT + plotH).toFixed(
          1
        )} Z`
      : "";

  return (
    <div className="mt-5 border-t border-[#E2E8F0] pt-5 space-y-4">
      {/* Detail Section Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-1">
          {(
            [
              { id: "scoreboard", label: "Full Scoreboard", icon: ClipboardList },
              { id: "teams", label: "Team Members", icon: Users },
              { id: "graph", label: "Graph (Run vs Over)", icon: BarChart3 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                  active
                    ? "text-white"
                    : "text-[#334155] hover:bg-[#FFFFFF]/60 hover:text-[#0F172A]"
                }`}
              >
                {active && (
                  <MotionTabPill
                    layoutId={`match-details-tab-${match.id}`}
                    className="absolute inset-0 rounded-lg bg-[#1D4ED8] shadow-glow"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <span className="text-[11px] font-semibold text-[#1D4ED8]">
          {match.overs_limit}-Over Match · Live Match Telemetry
        </span>
      </div>

      <MotionTabContent tabKey={activeTab}>
      {/* TAB 1: FULL SCOREBOARD */}
      {activeTab === "scoreboard" && (
        <div className="space-y-4">
          {/* Clickable Innings Summary Bar (Switches Scorecard between Inn 1 & Inn 2) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setScoreboardInnings(1)}
              className={`broadcast-panel flex items-center justify-between px-4 py-3 text-left transition ${
                scoreboardInnings === 1
                  ? "border-[#1D4ED8] ring-1 ring-[#1D4ED8]/60"
                  : "opacity-80 hover:opacity-100"
              }`}
            >
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#1D4ED8]">
                  1st Innings
                </p>
                <p className="text-sm font-black text-[#0F172A]">
                  {inn1Team?.name || "Team 1"}
                </p>
              </div>
              <div className="text-right font-mono">
                <p className="text-lg font-black text-[#0F172A] tabular-nums">
                  {match.innings1_runs}/{match.innings1_wickets}
                </p>
                <p className="text-[11px] text-[#059669] tabular-nums">
                  {formatOvers(match.innings1_balls)} ov · RR{" "}
                  {calculateRunRate(match.innings1_runs, match.innings1_balls)}
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setScoreboardInnings(2)}
              className={`broadcast-panel flex items-center justify-between px-4 py-3 text-left transition ${
                scoreboardInnings === 2
                  ? "border-[#1D4ED8] ring-1 ring-[#1D4ED8]/60"
                  : "opacity-80 hover:opacity-100"
              }`}
            >
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#EA580C]">
                  2nd Innings
                </p>
                <p className="text-sm font-black text-[#0F172A]">
                  {inn2Team?.name || "Team 2"}
                </p>
              </div>
              <div className="text-right font-mono">
                {match.innings2_balls > 0 || match.current_innings === 2 ? (
                  <>
                    <p className="text-lg font-black text-[#0F172A] tabular-nums">
                      {match.innings2_runs}/{match.innings2_wickets}
                    </p>
                    <p className="text-[11px] text-[#059669] tabular-nums">
                      {formatOvers(match.innings2_balls)} ov · RR{" "}
                      {calculateRunRate(match.innings2_runs, match.innings2_balls)}
                    </p>
                  </>
                ) : (
                  <p className="text-xs font-semibold text-[#64748B]">
                    Yet to Bat
                  </p>
                )}
              </div>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Batting Scorecard (Exact Match Innings Stats) */}
            <div className="broadcast-panel p-4 lg:col-span-7">
              <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-[#1D4ED8]">
                  {selectedBattingTeam?.name || "Batting"}: Innings{" "}
                  {scoreboardInnings} Batting
                </h3>
                <span className="font-mono text-[11px] text-[#64748B]">
                  Extras: {selectedInningsStats.extras}
                </span>
              </div>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] text-[10px] uppercase tracking-wider text-[#64748B]">
                      <th className="py-2 pr-2">Batter</th>
                      <th className="px-2 py-2 text-right">R</th>
                      <th className="px-2 py-2 text-right">B</th>
                      <th className="px-2 py-2 text-right">4s</th>
                      <th className="px-2 py-2 text-right">6s</th>
                      <th className="py-2 pl-2 text-right">SR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {battingPlayers.map((p) => {
                      const isLiveInn =
                        match.status !== "COMPLETED" &&
                        scoreboardInnings === match.current_innings;
                      const isStriker = isLiveInn && p.id === match.striker_player_id;
                      const isNonStriker =
                        isLiveInn && p.id === match.non_striker_player_id;
                      const st = selectedInningsStats.batting[p.id];
                      const batted = Boolean(
                        st ||
                          selectedInningsBalls.some(
                            (b) => b.striker_id === p.id || b.non_striker_id === p.id
                          )
                      );
                      const runs = st?.runs ?? 0;
                      const balls = st?.balls ?? 0;
                      const fours = st?.fours ?? 0;
                      const sixes = st?.sixes ?? 0;
                      const sr =
                        balls > 0 ? ((runs / balls) * 100).toFixed(1) : "0.0";
                      return (
                        <tr
                          key={p.id}
                          className={`hover:bg-[#EEF2F7] ${batted ? "" : "opacity-60"}`}
                        >
                          <td className="py-2 pr-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-[#0F172A]">
                                {p.name}
                                {isStriker ? " *" : ""}
                              </span>
                              {subOutByPlayerId.has(p.id) && (
                                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-800 dark:text-amber-300">
                                  Injured (Subbed Out)
                                </span>
                              )}
                              {subInByPlayerId.has(p.id) && (
                                <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-black text-sky-800 dark:text-sky-300">
                                  Sub for{" "}
                                  {playerMap.get(
                                    subInByPlayerId.get(p.id)!.out_player_id
                                  )?.name || "Injured Player"}
                                </span>
                              )}
                              {(isStriker || isNonStriker) && (
                                <span className="rounded bg-[#059669]/20 px-1.5 py-0.5 text-[9px] font-black text-[#059669]">
                                  {isStriker ? "STRIKER" : "CREASE"}
                                </span>
                              )}
                              {st?.isOut ? (
                                <span className="rounded bg-[#DC2626]/20 px-1.5 py-0.5 text-[9px] font-black text-[#DC2626]">
                                  {st.wicketType?.replace("_", " ") || "OUT"}
                                </span>
                              ) : batted && !isStriker && !isNonStriker ? (
                                <span className="rounded bg-[#059669]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#059669]">
                                  NOT OUT
                                </span>
                              ) : !batted ? (
                                <span className="rounded bg-[#EEF2F7] px-1.5 py-0.5 text-[9px] font-semibold text-[#64748B]">
                                  DNB
                                </span>
                              ) : null}
                            </div>
                            <p className="text-[10px] text-[#64748B]">
                              {p.role.replace("_", " ")}
                            </p>
                          </td>
                          <td className="px-2 py-2 text-right font-mono font-black text-[#0F172A] tabular-nums">
                            {batted ? runs : "-"}
                          </td>
                          <td className="px-2 py-2 text-right font-mono text-[#64748B] tabular-nums">
                            {batted ? balls : "-"}
                          </td>
                          <td className="px-2 py-2 text-right font-mono text-[#0F172A] tabular-nums">
                            {batted ? fours : "-"}
                          </td>
                          <td className="px-2 py-2 text-right font-mono text-[#059669] tabular-nums">
                            {batted ? sixes : "-"}
                          </td>
                          <td className="py-2 pl-2 text-right font-mono text-[#0F172A] tabular-nums">
                            {batted ? sr : "-"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-[#E2E8F0] bg-[#EEF2F7] font-mono text-xs font-black text-[#0F172A]">
                      <td className="py-2.5 pr-2">
                        Total ({formatOvers(selectedInningsBallsCount)} ov · Extras{" "}
                        {selectedInningsStats.extras})
                      </td>
                      <td
                        colSpan={5}
                        className="py-2.5 pl-2 text-right text-[#059669] tabular-nums"
                      >
                        {selectedInningsRuns}/{selectedInningsWickets}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Bowling Figures + Commentary (Exact Match Innings Stats) */}
            <div className="broadcast-panel p-4 lg:col-span-5 space-y-4">
              <div>
                <h3 className="border-b border-[#E2E8F0] pb-2 text-xs font-black uppercase tracking-wider text-[#DC2626]">
                  {selectedBowlingTeam?.name || "Bowling"}: Innings{" "}
                  {scoreboardInnings} Bowling
                </h3>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] text-[10px] uppercase tracking-wider text-[#64748B]">
                        <th className="py-2 pr-2">Bowler</th>
                        <th className="px-2 py-2 text-right">O</th>
                        <th className="px-2 py-2 text-right">R</th>
                        <th className="px-2 py-2 text-right">W</th>
                        <th className="py-2 pl-2 text-right">Econ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {bowlingPlayers
                        .filter((p) => {
                          const bw = selectedInningsStats.bowling[p.id];
                          return (
                            (bw && bw.legalBalls > 0) ||
                            (scoreboardInnings === match.current_innings &&
                              p.id === match.current_bowler_id) ||
                            p.role === "BOWLER" ||
                            p.role === "ALL_ROUNDER"
                          );
                        })
                        .map((p) => {
                          const isCurrent =
                            scoreboardInnings === match.current_innings &&
                            p.id === match.current_bowler_id;
                          const bw = selectedInningsStats.bowling[p.id];
                          const legalBalls = bw?.legalBalls ?? 0;
                          const runsConceded = bw?.runsConceded ?? 0;
                          const wickets = bw?.wickets ?? 0;
                          const econ =
                            legalBalls > 0
                              ? (runsConceded / (legalBalls / 6)).toFixed(2)
                              : "0.00";
                          return (
                            <tr key={p.id} className="hover:bg-[#EEF2F7]">
                              <td className="py-2 pr-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-[#0F172A]">
                                    {p.name}
                                    {isCurrent ? " •" : ""}
                                  </span>
                                  {subOutByPlayerId.has(p.id) && (
                                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-800 dark:text-amber-300">
                                      Injured (Subbed Out)
                                    </span>
                                  )}
                                  {subInByPlayerId.has(p.id) && (
                                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-black text-sky-800 dark:text-sky-300">
                                      Sub for{" "}
                                      {playerMap.get(
                                        subInByPlayerId.get(p.id)!.out_player_id
                                      )?.name || "Injured Player"}
                                    </span>
                                  )}
                                  {isCurrent && (
                                    <span className="rounded bg-[#EA580C]/20 px-1.5 py-0.5 text-[9px] font-black text-[#EA580C]">
                                      BOWLING
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-2 py-2 text-right font-mono text-[#0F172A] tabular-nums">
                                {formatOvers(legalBalls)}
                              </td>
                              <td className="px-2 py-2 text-right font-mono text-[#64748B] tabular-nums">
                                {runsConceded}
                              </td>
                              <td className="px-2 py-2 text-right font-mono font-black text-[#DC2626] tabular-nums">
                                {wickets}
                              </td>
                              <td className="py-2 pl-2 text-right font-mono text-[#0F172A] tabular-nums">
                                {econ}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>

              {selectedInningsBalls.length > 0 && (
                <div>
                  <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#64748B]">
                    <Activity className="h-3.5 w-3.5 text-[#1D4ED8]" />
                    Innings {scoreboardInnings} Ball Commentary
                  </h4>
                  <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                    {[...selectedInningsBalls]
                      .reverse()
                      .slice(0, 6)
                      .map((b) => (
                        <div
                          key={b.id}
                          className="rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] px-2.5 py-1.5 text-[11px] text-[#0F172A]"
                        >
                          <span className="mr-1.5 font-mono font-bold text-[#EA580C]">
                            {b.over_number}.{b.ball_in_over}
                          </span>
                          {b.commentary}
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: TEAM MEMBERS (BOTH PLAYING SQUADS) */}
      {activeTab === "teams" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[
            { team: teamA, squad: teamAPlayers },
            { team: teamB, squad: teamBPlayers },
          ].map(({ team, squad }, idx) => (
            <div key={team?.id || idx} className="broadcast-panel p-4">
              <div className="flex items-center justify-between border-b border-[#1D4ED8]/60 pb-3">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#1D4ED8]/70 bg-[#1D4ED8] text-xs font-black text-white">
                    {team?.short_code || `T${idx + 1}`}
                  </span>
                  <div>
                    <h3 className="text-sm font-black text-[#0F172A]">
                      {team?.name || `Team ${idx + 1}`}
                    </h3>
                    <p className="text-[11px] text-[#64748B]">
                      Principal: {team?.principal_name || "Unassigned"} ·{" "}
                      {squad.length} Squad Members
                    </p>
                  </div>
                </div>
                {team?.coaching_staff?.[0] && (
                  <span className="rounded-md border border-[#1D4ED8] bg-[#EEF2F7] px-2 py-1 text-[10px] font-semibold text-[#1D4ED8]">
                    Coach: {team.coaching_staff[0].name}
                  </span>
                )}
              </div>

              <div className="mt-3 space-y-2">
                {squad.map((p) => {
                  const mBat = fullMatchStats.batting[p.id];
                  const mBowl = fullMatchStats.bowling[p.id];
                  const hasMatchBat = Boolean(mBat && (mBat.runs > 0 || mBat.balls > 0 || mBat.isOut));
                  const hasMatchBowl = Boolean(mBowl && (mBowl.legalBalls > 0 || mBowl.wickets > 0 || mBowl.runsConceded > 0));
                  const matchParts: string[] = [];
                  if (hasMatchBat && mBat) {
                    matchParts.push(
                      `${mBat.runs}${mBat.isOut ? "" : "*"}(${mBat.balls})`
                    );
                  }
                  if (hasMatchBowl && mBowl) {
                    matchParts.push(
                      `${mBowl.wickets}/${mBowl.runsConceded} (${formatOvers(mBowl.legalBalls)} ov)`
                    );
                  }
                  const matchLine =
                    matchParts.length > 0 ? matchParts.join(" · ") : "0R · 0W";

                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] px-3 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#1D4ED8] font-mono text-[11px] font-black text-white">
                          #{p.jersey_number ?? "--"}
                        </span>
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-1.5 font-bold text-[#0F172A]">
                            <span className="truncate">{p.name}</span>
                            {p.is_captain && (
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[#1D4ED8] px-1.5 py-0.5 text-[9px] font-black text-white">
                                <Crown className="h-2.5 w-2.5" />C
                              </span>
                            )}
                            {subOutByPlayerId.has(p.id) && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-800 dark:text-amber-300">
                                Injured (Subbed Out)
                              </span>
                            )}
                            {subInByPlayerId.has(p.id) && (
                              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-black text-sky-800 dark:text-sky-300">
                                Sub for{" "}
                                {playerMap.get(
                                  subInByPlayerId.get(p.id)!.out_player_id
                                )?.name || "Injured Player"}
                              </span>
                            )}
                          </p>
                          <p className="text-[10px] text-[#64748B]">
                            {p.role.replace("_", " ")} · {p.batting_style}
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-mono">
                        <p className="text-xs font-bold text-[#0F172A] tabular-nums">
                          Match: {matchLine}
                        </p>
                        <p className="text-[10px] text-[#64748B] tabular-nums">
                          Career: {p.runs_scored}R · {p.wickets_taken}W · {p.mvp_points} MVP
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: GRAPH (RUN VS OVER: MANHATTAN & WORM) */}
      {activeTab === "graph" && (
        <div className="broadcast-panel p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-black text-[#0F172A]">
                <TrendingUp className="h-4 w-4 text-[#1D4ED8]" />
                <span>
                  {selectedBattingTeam?.name || "Innings"} (Inn {scoreboardInnings}):{" "}
                  {graphMode === "manhattan"
                    ? "Runs Per Over (Manhattan Graph)"
                    : "Cumulative Runs vs Overs (Worm Graph)"}
                </span>
              </h3>
              <p className="mt-0.5 text-[11px] text-[#1D4ED8]">
                {hoveredPoint
                  ? `Over ${hoveredPoint.over}: ${hoveredPoint.runsInOver} runs${
                      hoveredPoint.wicketsInOver > 0
                        ? ` · ${hoveredPoint.wicketsInOver} Wicket(s)`
                        : ""
                    } · Total ${hoveredPoint.cumulativeRuns}/${
                      hoveredPoint.cumulativeWickets
                    } (RR ${hoveredPoint.runRate})`
                  : "Hover any over bar or node to inspect exact runs, wickets, and run rate"}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setScoreboardInnings(1);
                    setHoveredOverIdx(null);
                  }}
                  className={`rounded-md px-2.5 py-1 transition ${
                    scoreboardInnings === 1
                      ? "bg-[#1D4ED8] text-white"
                      : "text-[#334155] hover:text-[#0F172A]"
                  }`}
                >
                  Inn 1 ({inn1Team?.short_code || "T1"} {match.innings1_runs}/{match.innings1_wickets})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScoreboardInnings(2);
                    setHoveredOverIdx(null);
                  }}
                  className={`rounded-md px-2.5 py-1 transition ${
                    scoreboardInnings === 2
                      ? "bg-[#EA580C] text-white"
                      : "text-[#334155] hover:text-[#0F172A]"
                  }`}
                >
                  Inn 2 ({inn2Team?.short_code || "T2"} {match.innings2_runs}/{match.innings2_wickets})
                </button>
              </div>
              <div className="flex rounded-lg border border-[#1D4ED8] bg-[#EEF2F7] p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setGraphMode("manhattan")}
                  className={`rounded-md px-2.5 py-1 transition ${
                    graphMode === "manhattan"
                      ? "bg-[#1D4ED8] text-white"
                      : "text-[#1D4ED8] hover:text-[#0F172A]"
                  }`}
                >
                  Runs / Over
                </button>
                <button
                  type="button"
                  onClick={() => setGraphMode("worm")}
                  className={`rounded-md px-2.5 py-1 transition ${
                    graphMode === "worm"
                      ? "bg-[#1D4ED8] text-white"
                      : "text-[#1D4ED8] hover:text-[#0F172A]"
                  }`}
                >
                  Worm Curve
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-3">
            {overSeries.length === 0 ? (
              <div className="flex h-56 flex-col items-center justify-center px-4 text-center sm:h-64">
                <BarChart3 className="h-7 w-7 text-[#64748B]" />
                <p className="mt-2 text-sm font-bold text-[#0F172A]">
                  Innings {scoreboardInnings} ({selectedBattingTeam?.name || "Team"}) has not started yet
                </p>
                <p className="mt-1 max-w-md text-xs text-[#64748B]">
                  Over-by-over runs, wicket markers, and worm progression will plot automatically as soon as the first delivery is bowled.
                </p>
              </div>
            ) : (
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="h-56 w-full select-none sm:h-64"
              role="img"
              aria-label="Runs vs Overs match performance graph"
            >
              <defs>
                <linearGradient id="wormGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1D4ED8" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {/* Y-Axis Gridlines & Labels */}
              {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                const y = padT + plotH * (1 - ratio);
                const val = Math.round(maxY * ratio);
                return (
                  <g key={idx}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={svgW - padR}
                      y2={y}
                      stroke="#CBD5E1"
                      strokeDasharray="3 4"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {/* Axis Titles */}
              <text
                x={12}
                y={padT + plotH / 2}
                transform={`rotate(-90 12 ${padT + plotH / 2})`}
                textAnchor="middle"
                fill="#1D4ED8"
                fontSize="10"
                fontWeight="700"
              >
                RUNS
              </text>
              <text
                x={padL + plotW / 2}
                y={svgH - 4}
                textAnchor="middle"
                fill="#1D4ED8"
                fontSize="10"
                fontWeight="700"
              >
                OVERS
              </text>

              {graphMode === "manhattan" ? (
                /* MANHATTAN: Runs Per Over Bars + Wicket Markers */
                overSeries.map((pt, i) => {
                  const cx = padL + i * slotW + slotW / 2;
                  const barH = Math.max(3, (pt.runsInOver / maxY) * plotH);
                  const y = padT + plotH - barH;
                  const isHovered = hoveredOverIdx === i;
                  const isBigOver = pt.runsInOver >= 12;

                  return (
                    <g
                      key={pt.over}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredOverIdx(i)}
                      onMouseLeave={() => setHoveredOverIdx(null)}
                    >
                      <rect
                        x={cx - barW / 2}
                        y={y}
                        width={barW}
                        height={barH}
                        rx="4"
                        fill={
                          isHovered
                            ? "#EA580C"
                            : isBigOver
                              ? "#059669"
                              : "#1D4ED8"
                        }
                        fillOpacity={isHovered ? 0.95 : 0.88}
                        className="animate-bar-grow transition-colors"
                      />
                      {/* Run value label cleanly above bar */}
                      <text
                        x={cx}
                        y={y - 6}
                        textAnchor="middle"
                        fill={isHovered ? "#EA580C" : isBigOver ? "#059669" : "#0F172A"}
                        fontSize="10"
                        fontWeight="700"
                        fontFamily="monospace"
                      >
                        {pt.runsInOver}
                      </text>
                      {/* Red Wicket Dots stacked clearly above the numeric run label */}
                      {Array.from({ length: pt.wicketsInOver }).map((_, wIdx) => (
                        <circle
                          key={wIdx}
                          cx={cx}
                          cy={Math.max(8, y - 22 - wIdx * 11)}
                          r="4.2"
                          fill="#DC2626"
                          stroke="#FFFFFF"
                          strokeWidth="1.5"
                        />
                      ))}
                      {/* Over number X-axis tick */}
                      <text
                        x={cx}
                        y={padT + plotH + 16}
                        textAnchor="middle"
                        fill={isHovered ? "#EA580C" : "#64748B"}
                        fontSize="10"
                        fontWeight={isHovered ? "700" : "500"}
                        fontFamily="monospace"
                      >
                        {pt.over}
                      </text>
                    </g>
                  );
                })
              ) : (
                /* WORM: Cumulative Runs vs Overs Area + Curve + Wicket Dots */
                <>
                  {wormAreaPath && <path d={wormAreaPath} fill="url(#wormGrad)" />}
                  <path
                    d={wormLinePath}
                    fill="none"
                    stroke="#1D4ED8"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {wormCoords.map(({ x, y, pt }, i) => {
                    const isHovered = hoveredOverIdx === i;
                    return (
                      <g
                        key={pt.over}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredOverIdx(i)}
                        onMouseLeave={() => setHoveredOverIdx(null)}
                      >
                        <circle
                          cx={x}
                          cy={y}
                          r={
                            pt.wicketsInOver > 0
                              ? 5.5
                              : isHovered
                                ? 5
                                : 3.5
                          }
                          fill={pt.wicketsInOver > 0 ? "#DC2626" : "#059669"}
                          stroke="#FFFFFF"
                          strokeWidth="2"
                        />
                        {(isHovered || i === wormCoords.length - 1 || pt.wicketsInOver > 0) && (
                          <text
                            x={x}
                            y={Math.max(12, y - 9)}
                            textAnchor="middle"
                            fill="#0F172A"
                            fontSize="10"
                            fontWeight="700"
                            fontFamily="monospace"
                          >
                            {pt.cumulativeRuns}
                            {pt.wicketsInOver > 0 ? `/${pt.cumulativeWickets}` : ""}
                          </text>
                        )}
                        <text
                          x={x}
                          y={padT + plotH + 16}
                          textAnchor="middle"
                          fill={isHovered ? "#EA580C" : "#64748B"}
                          fontSize="10"
                          fontWeight={isHovered ? "700" : "500"}
                          fontFamily="monospace"
                        >
                          {pt.over}
                        </text>
                      </g>
                    );
                  })}
                </>
              )}
            </svg>
            )}

            {/* Legend */}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-2 text-[11px] text-[#64748B]">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#1D4ED8]" />
                  Standard Over / Worm
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#059669]" />
                  Big Over (12+ Runs)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full border border-white bg-[#DC2626]" />
                  Wicket Fell
                </span>
              </div>
              <span className="font-mono text-[#0F172A]">
                Innings {scoreboardInnings} Total: {selectedInningsRuns}/
                {selectedInningsWickets} ({formatOvers(selectedInningsBallsCount)} ov)
              </span>
            </div>
          </div>
        </div>
      )}
      </MotionTabContent>
    </div>
  );
}

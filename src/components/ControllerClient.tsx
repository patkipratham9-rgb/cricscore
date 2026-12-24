"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Coins,
  Flag,
  HeartPulse,
  Lock,
  Play,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Trophy,
  Unlock,
  Zap,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Footer } from "@/components/Footer";
import { LiveMatchCard } from "@/components/LiveMatchCard";
import { Navbar } from "@/components/Navbar";
import { TossCoinWidget } from "@/components/TossCoinWidget";
import { notifyLiveUpdate, useRealtimeSync } from "@/hooks/useRealtimeSync";
import {
  apiFetch,
  OP_CTRL_BALL,
  OP_CTRL_LIFECYCLE,
  OP_CTRL_MATCHES,
  OP_CTRL_TOSS,
} from "@/lib/client-api";
import { formatDateTimeIST } from "@/lib/date-ist";
import {
  computeInningsPlayerStats,
  getMatchDecisionInfo,
  isMatchDecided,
} from "@/lib/scoring";
import type {
  BallEventRecord,
  ExtraDeliveryType,
  MatchRecord,
  MatchSubstitutionRecord,
  PlayerRecord,
  SessionPayload,
  TeamRecord,
  TossDecision,
  WicketDismissalType,
} from "@/types";

export interface ControllerPayload {
  matches: MatchRecord[];
  teams: TeamRecord[];
  players: PlayerRecord[];
  ballsByMatch: Record<string, BallEventRecord[]>;
  substitutionsByMatch?: Record<string, MatchSubstitutionRecord[]>;
}

function getDefaultTomorrowISTInputValue(): string {
  const tomorrowUtc = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(tomorrowUtc);
  const year = parts.find((p) => p.type === "year")?.value || "2026";
  const month = parts.find((p) => p.type === "month")?.value || "01";
  const day = parts.find((p) => p.type === "day")?.value || "01";
  return `${year}-${month}-${day}T09:30`;
}

interface ControllerClientProps {
  session: SessionPayload;
  tournamentName: string;
  initialData: ControllerPayload;
}

export function ControllerClient({
  session,
  tournamentName,
  initialData,
}: ControllerClientProps) {
  const [data, setData] = useState<ControllerPayload>(initialData);

  const defaultSelectedId =
    initialData.matches.find(
      (m) => m.status === "LIVE" || m.status === "SUSPENDED" || m.status === "TOSS"
    )?.id ||
    initialData.matches.find((m) => m.status === "UPCOMING")?.id ||
    initialData.matches[0]?.id ||
    "";

  const [selectedMatchId, setSelectedMatchId] = useState(defaultSelectedId);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Toss form state
  const [tossWinnerId, setTossWinnerId] = useState("");
  const [tossDecision, setTossDecision] = useState<TossDecision>("BAT");

  // Wicket Modal/Panel state
  const [showWicketPanel, setShowWicketPanel] = useState(false);
  const [wicketType, setWicketType] = useState<WicketDismissalType>("CAUGHT");
  const [nextBatterId, setNextBatterId] = useState("");

  // Injured Substitution Panel state
  const [showSubPanel, setShowSubPanel] = useState(false);
  const [subTeamId, setSubTeamId] = useState("");
  const [subOutPlayerId, setSubOutPlayerId] = useState("");
  const [subInPlayerId, setSubInPlayerId] = useState("");
  const [subReason, setSubReason] = useState("Injury");

  // Stumps / Play Suspended Panel state
  const [showStumpsPanel, setShowStumpsPanel] = useState(false);
  const [stumpsResumeLocal, setStumpsResumeLocal] = useState(() =>
    getDefaultTomorrowISTInputValue()
  );

  // Complete Match Panel state
  const [showCompletePanel, setShowCompletePanel] = useState(false);
  const [winnerOverrideId, setWinnerOverrideId] = useState<string>("AUTO");
  const [customSummary, setCustomSummary] = useState("");
  const [pomId, setPomId] = useState("");
  const [showReopenConfirm, setShowReopenConfirm] = useState(false);

  const refreshController = useCallback(async () => {
    try {
      const res = await apiFetch(OP_CTRL_MATCHES, { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as ControllerPayload;
        setData(next);
      }
    } catch {
      // ignore
    }
  }, []);

  const realtimeStatus = useRealtimeSync(refreshController);

  const teamMap = useMemo(
    () => new Map(data.teams.map((t) => [t.id, t])),
    [data.teams]
  );

  const activeMatch = useMemo(
    () => data.matches.find((m) => m.id === selectedMatchId) || null,
    [data.matches, selectedMatchId]
  );

  const activeBalls = useMemo(
    () => (activeMatch ? data.ballsByMatch[activeMatch.id] || [] : []),
    [activeMatch, data.ballsByMatch]
  );

  const activeSubstitutions = useMemo(
    () => (activeMatch ? data.substitutionsByMatch?.[activeMatch.id] || [] : []),
    [activeMatch, data.substitutionsByMatch]
  );

  const playerMap = useMemo(
    () => new Map(data.players.map((p) => [p.id, p])),
    [data.players]
  );

  const subOutIds = useMemo(
    () => new Set(activeSubstitutions.map((s) => s.out_player_id)),
    [activeSubstitutions]
  );

  const subInByPlayerId = useMemo(
    () => new Map(activeSubstitutions.map((s) => [s.in_player_id, s])),
    [activeSubstitutions]
  );

  const effectiveSubTeamId =
    subTeamId ||
    activeMatch?.batting_team_id ||
    activeMatch?.team_a_id ||
    "";

  const subTeamSquad = useMemo(
    () => data.players.filter((p) => p.team_id === effectiveSubTeamId),
    [data.players, effectiveSubTeamId]
  );

  const eligibleOutPlayers = useMemo(() => {
    const activeIds = new Set(
      [
        activeMatch?.striker_player_id,
        activeMatch?.non_striker_player_id,
        activeMatch?.current_bowler_id,
      ].filter(Boolean)
    );
    return [...subTeamSquad]
      .filter((p) => !subOutIds.has(p.id))
      .sort((a, b) => {
        const aOnField = activeIds.has(a.id) ? 0 : 1;
        const bOnField = activeIds.has(b.id) ? 0 : 1;
        if (aOnField !== bOnField) return aOnField - bOnField;
        return a.name.localeCompare(b.name);
      });
  }, [subTeamSquad, subOutIds, activeMatch]);

  const eligibleInPlayers = useMemo(
    () =>
      subTeamSquad.filter(
        (p) => p.id !== subOutPlayerId && !subOutIds.has(p.id)
      ),
    [subTeamSquad, subOutPlayerId, subOutIds]
  );

  const activeInningsStats = useMemo(
    () =>
      activeMatch
        ? computeInningsPlayerStats(activeBalls, activeMatch.current_innings)
        : null,
    [activeMatch, activeBalls]
  );

  const battingSquad = useMemo(() => {
    if (!activeMatch?.batting_team_id) return [];
    return data.players.filter((p) => p.team_id === activeMatch.batting_team_id);
  }, [data.players, activeMatch?.batting_team_id]);

  const bowlingSquad = useMemo(() => {
    if (!activeMatch?.bowling_team_id) return [];
    return data.players.filter((p) => p.team_id === activeMatch.bowling_team_id);
  }, [data.players, activeMatch?.bowling_team_id]);

  const matchPlayers = useMemo(() => {
    if (!activeMatch) return [];
    return data.players.filter(
      (p) =>
        p.team_id === activeMatch.team_a_id || p.team_id === activeMatch.team_b_id
    );
  }, [data.players, activeMatch]);

  const matchDecision = useMemo(
    () => getMatchDecisionInfo(activeMatch, { teamMap }),
    [activeMatch, teamMap]
  );
  const matchLocked = useMemo(
    () => isMatchDecided(activeMatch),
    [activeMatch]
  );
  const isSuspended = activeMatch?.status === "SUSPENDED";
  const currentInningsBallCount = useMemo(() => {
    if (!activeMatch) return 0;
    return activeBalls.filter(
      (b) => b.innings_number === activeMatch.current_innings
    ).length;
  }, [activeMatch, activeBalls]);
  const scoringDisabled =
    busy || matchLocked || isSuspended || activeMatch?.status === "INNINGS_BREAK";

  function notify(type: "ok" | "err", text: string) {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((cur) => (cur?.text === text ? null : cur));
    }, 4000);
  }

  async function handleTossSubmit(targetStatus: "TOSS" | "LIVE") {
    if (!activeMatch) return;
    const winner = tossWinnerId || activeMatch.team_a_id;
    setBusy(true);
    try {
      const res = await apiFetch(OP_CTRL_TOSS, {
        id: activeMatch.id,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tossWinnerTeamId: winner,
          tossDecision,
          targetStatus,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      if (out.match) {
        setData((prev) => ({
          ...prev,
          matches: prev.matches.map((m) =>
            m.id === out.match.id ? out.match : m
          ),
        }));
      }
      notifyLiveUpdate("matches");
      notify(
        "ok",
        targetStatus === "LIVE"
          ? "Toss recorded & Match is now LIVE across all broadcasts!"
          : "Toss recorded. Ready to start live play."
      );
      void refreshController();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Toss update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleScoreBall(params: {
    runsOffBat: number;
    extraType?: ExtraDeliveryType;
    extraRuns?: number;
    isWicket?: boolean;
    wicketType?: WicketDismissalType | null;
    nextBatterId?: string | null;
  }) {
    if (!activeMatch) return;
    if (isMatchDecided(activeMatch)) {
      notify(
        "err",
        "Scoring is locked because this match is already decided. Undo the last delivery or reopen the match to make corrections."
      );
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch(OP_CTRL_BALL, {
        id: activeMatch.id,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runsOffBat: params.runsOffBat,
          extraType: params.extraType || "NONE",
          extraRuns: params.extraRuns ?? 0,
          isWicket: Boolean(params.isWicket),
          wicketType: params.wicketType || null,
          nextBatterId: params.nextBatterId || null,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      // Immediately patch live match score & ball feed on screen (0ms lag)
      if (out.match && out.ball) {
        setData((prev) => ({
          ...prev,
          matches: prev.matches.map((m) =>
            m.id === out.match.id ? out.match : m
          ),
          ballsByMatch: {
            ...prev.ballsByMatch,
            [out.match.id]: [
              ...(prev.ballsByMatch[out.match.id] || []),
              out.ball,
            ].slice(-300),
          },
        }));
      }
      notifyLiveUpdate("balls");
      setShowWicketPanel(false);
      setNextBatterId("");
      notify("ok", out.ball.commentary);
      void refreshController();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Scoring failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUndoLastBall() {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const res = await apiFetch(OP_CTRL_BALL, {
        id: activeMatch.id,
        method: "DELETE",
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      if (out.match && out.removedBall) {
        setData((prev) => ({
          ...prev,
          matches: prev.matches.map((m) =>
            m.id === out.match.id ? out.match : m
          ),
          ballsByMatch: {
            ...prev.ballsByMatch,
            [out.match.id]: (prev.ballsByMatch[out.match.id] || []).filter(
              (b) => b.id !== out.removedBall.id
            ),
          },
        }));
      }
      notifyLiveUpdate("balls");
      notify("ok", "Last delivery undone and player statistics rolled back.");
      void refreshController();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Undo failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLifecycle(payload: Record<string, unknown>, okMsg: string) {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const res = await apiFetch(OP_CTRL_LIFECYCLE, {
          id: activeMatch.id,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      if (out.match) {
        setData((prev) => ({
          ...prev,
          matches: prev.matches.map((m) =>
            m.id === out.match.id ? out.match : m
          ),
          substitutionsByMatch: out.substitution
            ? {
                ...(prev.substitutionsByMatch || {}),
                [out.match.id]: [
                  ...(prev.substitutionsByMatch?.[out.match.id] || []),
                  out.substitution as MatchSubstitutionRecord,
                ],
              }
            : prev.substitutionsByMatch,
        }));
      }
      notifyLiveUpdate("matches");
      setShowCompletePanel(false);
      setShowReopenConfirm(false);
      setShowSubPanel(false);
      setShowStumpsPanel(false);
      setSubOutPlayerId("");
      setSubInPlayerId("");
      notify("ok", okMsg);
      void refreshController();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  const showMobilePad = Boolean(
    activeMatch && activeMatch.status === "LIVE" && !matchLocked
  );

  const pinnedInnRuns = activeMatch
    ? activeMatch.current_innings === 1
      ? activeMatch.innings1_runs
      : activeMatch.innings2_runs
    : 0;
  const pinnedInnWkts = activeMatch
    ? activeMatch.current_innings === 1
      ? activeMatch.innings1_wickets
      : activeMatch.innings2_wickets
    : 0;
  const pinnedInnBalls = activeMatch
    ? activeMatch.current_innings === 1
      ? activeMatch.innings1_balls
      : activeMatch.innings2_balls
    : 0;
  const pinnedBattingTeam = activeMatch?.batting_team_id
    ? teamMap.get(activeMatch.batting_team_id)
    : activeMatch
      ? teamMap.get(activeMatch.team_a_id)
      : null;

  return (
    <div
      className={`min-h-[100dvh] ${
        showMobilePad
          ? "pb-[calc(10rem+env(safe-area-inset-bottom))] lg:pb-16"
          : "pb-[calc(4rem+env(safe-area-inset-bottom))]"
      }`}
    >
      <Navbar
        session={session}
        realtimeStatus={realtimeStatus}
        tournamentName={tournamentName}
      />

      {/* Pinned Mobile Live Score Header */}
      {activeMatch &&
        (activeMatch.status === "LIVE" ||
          activeMatch.status === "SUSPENDED" ||
          activeMatch.status === "INNINGS_BREAK") && (
          <div className="sticky top-[61px] z-30 border-b border-[#E2E8F0] bg-[#FFFFFF]/95 px-3 py-2 backdrop-blur-xl lg:hidden">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="rounded bg-[#EA580C]/15 px-1.5 py-0.5 text-[10px] font-black uppercase text-[#EA580C]">
                  {matchLocked
                    ? "LOCKED"
                    : isSuspended
                      ? "STUMPS"
                      : `INN ${activeMatch.current_innings}`}
                </span>
                <span className="truncate font-display text-sm font-bold text-[#0F172A]">
                  {pinnedBattingTeam?.short_code || "BAT"}
                </span>
                <span className="font-mono text-base font-black text-[#1D4ED8] tabular-nums">
                  {pinnedInnRuns}/{pinnedInnWkts}
                </span>
                <span className="font-mono text-xs text-[#64748B] tabular-nums">
                  ({Math.floor(pinnedInnBalls / 6)}.{pinnedInnBalls % 6} ov)
                </span>
              </div>
              {activeMatch.current_innings === 2 && activeMatch.target_runs && (
                <span className="shrink-0 font-mono text-xs font-bold text-[#059669] tabular-nums">
                  Tgt {activeMatch.target_runs}
                </span>
              )}
            </div>
          </div>
        )}

      <main className="mx-auto max-w-7xl space-y-6 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Match Controller Deck" },
          ]}
        />

        {/* Console Header + Assigned Match Selector */}
        <section className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#1D4ED8]">
              Official Match Scorer &amp; Lifecycle Console
            </p>
            <h1 className="mt-1 text-2xl font-black text-[#0F172A] sm:text-3xl">
              Match Controller Deck
            </h1>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <select
              aria-label="Select assigned match"
              value={selectedMatchId}
              onChange={(e) => {
                setSelectedMatchId(e.target.value);
                setTossWinnerId("");
                setShowWicketPanel(false);
                setShowCompletePanel(false);
                setShowReopenConfirm(false);
                setShowSubPanel(false);
                setShowStumpsPanel(false);
                setSubTeamId("");
                setSubOutPlayerId("");
                setSubInPlayerId("");
              }}
              className="broadcast-input min-h-[44px] w-full text-xs font-semibold sm:w-auto sm:min-w-[260px]"
            >
              {data.matches.map((m) => {
                const tA = teamMap.get(m.team_a_id);
                const tB = teamMap.get(m.team_b_id);
                return (
                  <option key={m.id} value={m.id}>
                    [{m.status}] {m.title} ({tA?.short_code} vs {tB?.short_code})
                  </option>
                );
              })}
            </select>
          </div>
        </section>

        {feedback && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
              feedback.type === "ok"
                ? "border-[#059669]/40 bg-[#059669]/10 text-[#059669]"
                : "border-[#DC2626]/40 bg-[#DC2626]/10 text-[#DC2626]"
            }`}
          >
            {feedback.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {!activeMatch ? (
          <div className="broadcast-card p-10 text-center text-sm text-[#64748B]">
            No matches are currently assigned to your Controller account. Ask an
            Administrator to assign a scheduled match to{" "}
            <strong className="text-[#0F172A]">{session.username}</strong>.
          </div>
        ) : (
          <>
            {/* Live Scoreboard Preview */}
            <LiveMatchCard
              match={activeMatch}
              teams={data.teams}
              players={data.players}
              recentBalls={activeBalls}
              substitutions={activeSubstitutions}
            />

            {/* STAGE 1: PRE-MATCH / TOSS STATE */}
            {(activeMatch.status === "UPCOMING" ||
              activeMatch.status === "TOSS") && (
              <section className="broadcast-card p-5 sm:p-6">
                <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-3.5">
                  <Coins className="h-5 w-5 text-[#EA580C]" />
                  <h2 className="text-base font-black text-[#0F172A]">
                    Stage 1 · Pre-Match Coin Toss &amp; Launch
                  </h2>
                </div>

                <div className="mt-4">
                  <TossCoinWidget
                    key={activeMatch.id}
                    teamA={teamMap.get(activeMatch.team_a_id)}
                    teamB={teamMap.get(activeMatch.team_b_id)}
                    onResult={(winnerId, face) => {
                      setTossWinnerId(winnerId);
                      const winnerName = teamMap.get(winnerId)?.name || "Team";
                      notify(
                        "ok",
                        `Coin landed on ${face}: ${winnerName} won the toss! Select BAT or BOWL and save.`
                      );
                    }}
                  />
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-bold uppercase text-[#64748B]">
                      Toss Winning Team
                    </label>
                    <select
                      value={
                        tossWinnerId ||
                        activeMatch.toss_winner_team_id ||
                        activeMatch.team_a_id
                      }
                      onChange={(e) => setTossWinnerId(e.target.value)}
                      className="broadcast-input"
                    >
                      <option value={activeMatch.team_a_id}>
                        {teamMap.get(activeMatch.team_a_id)?.name}
                      </option>
                      <option value={activeMatch.team_b_id}>
                        {teamMap.get(activeMatch.team_b_id)?.name}
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-bold uppercase text-[#64748B]">
                      Captain&apos;s Decision
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(["BAT", "BOWL"] as const).map((dec) => (
                        <button
                          key={dec}
                          type="button"
                          onClick={() => setTossDecision(dec)}
                          className={`min-h-[44px] min-w-[44px] rounded-lg border py-2.5 text-xs font-black transition ${
                            tossDecision === dec
                              ? "border-[#1D4ED8] bg-[#1D4ED8]/10 text-[#1D4ED8]"
                              : "border-[#E2E8F0] bg-[#EEF2F7] text-[#64748B] hover:text-[#0F172A]"
                          }`}
                        >
                          ELECT TO {dec}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col justify-end gap-2 sm:flex-row sm:items-end">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTossSubmit("TOSS")}
                      className="broadcast-btn-secondary min-h-[44px] flex-1"
                    >
                      Save Toss
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleTossSubmit("LIVE")}
                      className="broadcast-btn-primary min-h-[44px] flex-1 bg-[#059669] hover:bg-[#047857]"
                    >
                      <Play className="h-4 w-4" />
                      <span>Go LIVE</span>
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* LOCKED WINNER BANNER (Hard-Lock Scoring Once Either Team Wins) */}
            <AnimatePresence>
              {matchLocked && (
                <motion.section
                  key={`winner-lock-${activeMatch.id}-${matchDecision.winnerTeamId || "done"}`}
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  role="status"
                  aria-live="polite"
                  className="broadcast-card border-2 border-[#059669]/60 bg-[#059669]/5 p-5 sm:p-6"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex items-start gap-3.5">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#059669]/40 bg-[#059669] text-white shadow-glow-emerald">
                        <Trophy className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-[#059669]/40 bg-[#059669]/15 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-[#059669]">
                            <Lock className="h-3 w-3" />
                            Scoring Locked · Match Decided
                          </span>
                          {activeMatch.status !== "COMPLETED" && (
                            <span className="rounded-md border border-[#EA580C]/40 bg-[#EA580C]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#EA580C]">
                              Pending Official Sync
                            </span>
                          )}
                        </div>
                        <h2 className="mt-1.5 font-display text-lg font-bold text-[#0F172A] sm:text-xl">
                          {matchDecision.summary ||
                            activeMatch.result_summary ||
                            "Match Result Decided"}
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                          All run, extra, boundary, and wicket actions are disabled
                          to protect match integrity. Use an explicit correction
                          action below to undo the winning delivery or reopen the
                          match.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeMatch.status !== "COMPLETED" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setShowCompletePanel(true)}
                          className="broadcast-btn-primary min-h-[44px] min-w-[44px] bg-[#059669] text-white hover:bg-[#047857]"
                        >
                          <Flag className="h-4 w-4" />
                          <span>Finalize &amp; Sync Table</span>
                        </button>
                      )}
                      {currentInningsBallCount > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleUndoLastBall}
                          className="broadcast-btn-danger min-h-[44px] min-w-[44px] text-xs font-bold"
                        >
                          <RotateCcw className="h-4 w-4" />
                          <span>Undo Last Delivery</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setShowReopenConfirm((v) => !v)}
                        className="broadcast-btn-secondary min-h-[44px] min-w-[44px] text-xs font-bold"
                      >
                        <Unlock className="h-4 w-4" />
                        <span>Reopen Match</span>
                      </button>
                    </div>
                  </div>

                  {showReopenConfirm && (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EA580C]/40 bg-[#EA580C]/10 p-4">
                      <p className="text-xs font-semibold text-[#0F172A]">
                        Unlock scoring for this match? Choose standard reopen to
                        correct scoring, or activate Super Over for a tie-breaker.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleLifecycle(
                              { action: "REOPEN_MATCH", superOver: false },
                              "Match reopened. Scoring controls are unlocked."
                            )
                          }
                          className="broadcast-btn-primary min-h-[44px] min-w-[44px] bg-[#EA580C] text-xs text-white hover:bg-[#C2410C]"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          <span>Confirm Reopen</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleLifecycle(
                              { action: "REOPEN_MATCH", superOver: true },
                              "Super Over activated! Scoring controls unlocked."
                            )
                          }
                          className="broadcast-btn-primary min-h-[44px] min-w-[44px] text-xs"
                        >
                          <Zap className="h-3.5 w-3.5" />
                          <span>Start Super Over</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setShowReopenConfirm(false)}
                          className="broadcast-btn-secondary min-h-[44px] min-w-[44px] text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </motion.section>
              )}
            </AnimatePresence>

            {/* STUMPS / PLAY SUSPENDED BANNER (Continue Tomorrow) */}
            <AnimatePresence>
              {isSuspended && !matchLocked && (
                <motion.section
                  key={`stumps-lock-${activeMatch.id}`}
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  role="status"
                  aria-live="polite"
                  className="broadcast-card border-2 border-amber-500/60 bg-amber-500/10 p-5 sm:p-6"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex items-start gap-3.5">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-600 text-white">
                        <Clock className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/50 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-amber-900 dark:text-amber-200">
                            <Lock className="h-3 w-3" />
                            Stumps · Scoring Locked
                          </span>
                          {activeMatch.resume_at && (
                            <span className="rounded-md border border-amber-500/40 bg-white/70 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-900 tabular-nums dark:bg-slate-900/70 dark:text-amber-200">
                              Resumes{" "}
                              {formatDateTimeIST(activeMatch.resume_at, {
                                short: true,
                              })}
                            </span>
                          )}
                        </div>
                        <h2 className="mt-1.5 font-display text-lg font-bold text-[#0F172A] sm:text-xl">
                          Match will continue tomorrow
                        </h2>
                        <p className="mt-1 text-xs leading-relaxed text-[#334155]">
                          Score, wickets, overs, striker, non-striker, and bowler are
                          preserved. Click Resume Match tomorrow to unlock ball-by-ball
                          scoring.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleLifecycle(
                            { action: "RESUME_MATCH" },
                            "Match resumed! Live scoring controls unlocked."
                          )
                        }
                        className="broadcast-btn-primary min-h-[44px] min-w-[44px] bg-[#059669] text-white hover:bg-[#047857]"
                      >
                        <Play className="h-4 w-4" />
                        <span>Resume Match</span>
                      </button>
                    </div>
                  </div>
                </motion.section>
              )}
            </AnimatePresence>

            {/* STAGE 2: LIVE SCORING ENGINE */}
            {(activeMatch.status === "LIVE" ||
              activeMatch.status === "SUSPENDED" ||
              activeMatch.status === "INNINGS_BREAK" ||
              activeMatch.status === "COMPLETED") && (
              <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Scoring Keypad */}
                <div className="broadcast-card space-y-5 p-5 lg:col-span-8">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {matchLocked ? (
                        <Lock className="h-5 w-5 text-[#059669]" />
                      ) : (
                        <Zap className="h-5 w-5 text-[#1D4ED8]" />
                      )}
                      <h2 className="text-base font-black text-[#0F172A]">
                        Stage 2 · Live Ball-by-Ball Scoring Engine
                      </h2>
                      {activeMatch.is_super_over && !matchLocked && (
                        <span className="rounded-md border border-[#EA580C]/40 bg-[#EA580C]/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#EA580C]">
                          SUPER OVER ACTIVE
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busy || currentInningsBallCount === 0}
                      onClick={handleUndoLastBall}
                      className="broadcast-btn-danger min-h-[44px] min-w-[44px] py-2 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Undo Last Delivery</span>
                    </button>
                  </div>

                  {/* Active Crease & Bowler Selectors */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase text-[#1D4ED8]">
                        Striker *
                      </label>
                      <select
                        disabled={matchLocked || isSuspended}
                        value={activeMatch.striker_player_id || ""}
                        onChange={(e) =>
                          handleLifecycle(
                            {
                              action: "UPDATE_PLAYERS",
                              strikerId: e.target.value || null,
                            },
                            "Striker updated."
                          )
                        }
                        className="broadcast-input min-h-[44px] py-2 text-xs disabled:opacity-50"
                      >
                        <option value="">Select Striker</option>
                        {battingSquad.map((p) => (
                          <option
                            key={p.id}
                            value={p.id}
                            disabled={subOutIds.has(p.id)}
                          >
                            {p.name} ({activeInningsStats?.batting[p.id]?.runs ?? 0}R)
                            {subOutIds.has(p.id)
                              ? " [Injured · Subbed Out]"
                              : subInByPlayerId.has(p.id)
                                ? " [Sub]"
                                : ""}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase text-[#64748B]">
                        Non-Striker
                      </label>
                      <select
                        disabled={matchLocked || isSuspended}
                        value={activeMatch.non_striker_player_id || ""}
                        onChange={(e) =>
                          handleLifecycle(
                            {
                              action: "UPDATE_PLAYERS",
                              nonStrikerId: e.target.value || null,
                            },
                            "Non-striker updated."
                          )
                        }
                        className="broadcast-input min-h-[44px] py-2 text-xs disabled:opacity-50"
                      >
                        <option value="">Select Non-Striker</option>
                        {battingSquad.map((p) => (
                          <option
                            key={p.id}
                            value={p.id}
                            disabled={subOutIds.has(p.id)}
                          >
                            {p.name} ({activeInningsStats?.batting[p.id]?.runs ?? 0}R)
                            {subOutIds.has(p.id)
                              ? " [Injured · Subbed Out]"
                              : subInByPlayerId.has(p.id)
                                ? " [Sub]"
                                : ""}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase text-[#DC2626]">
                        Current Bowler
                      </label>
                      <select
                        disabled={matchLocked || isSuspended}
                        value={activeMatch.current_bowler_id || ""}
                        onChange={(e) =>
                          handleLifecycle(
                            {
                              action: "UPDATE_PLAYERS",
                              bowlerId: e.target.value || null,
                            },
                            "Bowler changed."
                          )
                        }
                        className="broadcast-input min-h-[44px] py-2 text-xs disabled:opacity-50"
                      >
                        <option value="">Select Bowler</option>
                        {bowlingSquad.map((p) => (
                          <option
                            key={p.id}
                            value={p.id}
                            disabled={subOutIds.has(p.id)}
                          >
                            {p.name} ({activeInningsStats?.bowling[p.id]?.wickets ?? 0}W)
                            {subOutIds.has(p.id)
                              ? " [Injured · Subbed Out]"
                              : subInByPlayerId.has(p.id)
                                ? " [Sub]"
                                : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Quick-Action Run Buttons (+0, +1, +2, +3, +4, +6) */}
                  <div>
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                      Runs Off the Bat (Legal Delivery)
                    </p>
                    <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                      {[
                        { runs: 0, label: "+0", sub: "Dot", style: "border-[#E2E8F0] bg-[#EEF2F7] text-[#0F172A] hover:border-[#1D4ED8]" },
                        { runs: 1, label: "+1", sub: "Single", style: "border-[#E2E8F0] bg-[#EEF2F7] text-[#0F172A] hover:border-[#1D4ED8]" },
                        { runs: 2, label: "+2", sub: "Two", style: "border-[#E2E8F0] bg-[#EEF2F7] text-[#0F172A] hover:border-[#1D4ED8]" },
                        { runs: 3, label: "+3", sub: "Three", style: "border-[#E2E8F0] bg-[#EEF2F7] text-[#0F172A] hover:border-[#1D4ED8]" },
                        { runs: 4, label: "+4", sub: "FOUR!", style: "border-[#059669]/80 bg-[#059669]/15 text-[#059669] hover:bg-[#059669] hover:text-white" },
                        { runs: 6, label: "+6", sub: "SIX!", style: "border-[#059669] bg-[#059669] text-white shadow-glow-emerald hover:bg-[#047857]" },
                      ].map((btn) => (
                        <button
                          key={btn.runs}
                          type="button"
                          disabled={scoringDisabled}
                          aria-disabled={scoringDisabled}
                          onClick={() => handleScoreBall({ runsOffBat: btn.runs })}
                          className={`flex min-h-[60px] min-w-[44px] flex-col items-center justify-center rounded-xl border py-3 font-mono tabular-nums transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${btn.style}`}
                        >
                          <span className="text-2xl font-black">{btn.label}</span>
                          <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wider opacity-90">
                            {btn.sub}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Extras, Wicket & Utility Controls */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                    <button
                      type="button"
                      disabled={scoringDisabled}
                      aria-disabled={scoringDisabled}
                      onClick={() =>
                        handleScoreBall({
                          runsOffBat: 0,
                          extraType: "WIDE",
                          extraRuns: 1,
                        })
                      }
                      className="min-h-[48px] min-w-[44px] rounded-xl border border-[#EA580C]/45 bg-[#EA580C]/10 px-2 py-3 text-xs font-black text-[#C2410C] transition hover:bg-[#EA580C]/20 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      WIDE (+1)
                    </button>
                    <button
                      type="button"
                      disabled={scoringDisabled}
                      aria-disabled={scoringDisabled}
                      onClick={() =>
                        handleScoreBall({
                          runsOffBat: 0,
                          extraType: "NO_BALL",
                          extraRuns: 1,
                        })
                      }
                      className="min-h-[48px] min-w-[44px] rounded-xl border border-[#EA580C]/45 bg-[#EA580C]/10 px-2 py-3 text-xs font-black text-[#C2410C] transition hover:bg-[#EA580C]/20 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      NO BALL (+1)
                    </button>
                    <button
                      type="button"
                      disabled={scoringDisabled}
                      aria-disabled={scoringDisabled}
                      onClick={() =>
                        handleScoreBall({
                          runsOffBat: 0,
                          extraType: "BYE",
                          extraRuns: 1,
                        })
                      }
                      className="min-h-[48px] min-w-[44px] rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] px-2 py-3 text-xs font-bold text-[#0F172A] transition hover:border-[#1D4ED8]/50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      BYE (+1)
                    </button>
                    <button
                      type="button"
                      disabled={scoringDisabled}
                      aria-disabled={scoringDisabled}
                      onClick={() => setShowWicketPanel((v) => !v)}
                      className="min-h-[48px] min-w-[44px] rounded-xl border border-[#DC2626]/45 bg-[#DC2626]/10 px-2 py-3 text-xs font-black text-[#DC2626] transition hover:bg-[#DC2626]/20 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      WICKET!
                    </button>
                    <button
                      type="button"
                      disabled={scoringDisabled}
                      aria-disabled={scoringDisabled}
                      onClick={() =>
                        handleLifecycle(
                          { action: "SWAP_STRIKE" },
                          "Batters swapped strike."
                        )
                      }
                      className="inline-flex min-h-[48px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] px-2 py-3 text-xs font-bold text-[#0F172A] transition hover:border-[#1D4ED8]/50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      <span>Swap</span>
                    </button>
                  </div>

                  {/* Wicket Details Confirmation Drawer */}
                  {showWicketPanel && !matchLocked && (
                    <div className="rounded-xl border border-[#DC2626]/40 bg-[#DC2626]/10 p-4 space-y-3">
                      <p className="text-xs font-black uppercase tracking-wider text-[#DC2626]">
                        Confirm Wicket Dismissal
                      </p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                            Dismissal Type
                          </label>
                          <select
                            value={wicketType}
                            onChange={(e) =>
                              setWicketType(e.target.value as WicketDismissalType)
                            }
                            className="broadcast-input min-h-[44px] text-xs"
                          >
                            <option value="CAUGHT">Caught</option>
                            <option value="BOWLED">Bowled</option>
                            <option value="LBW">LBW</option>
                            <option value="RUN_OUT">Run Out</option>
                            <option value="STUMPED">Stumped</option>
                            <option value="HIT_WICKET">Hit Wicket</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                            Next Incoming Batter
                          </label>
                          <select
                            value={nextBatterId}
                            onChange={(e) => setNextBatterId(e.target.value)}
                            className="broadcast-input min-h-[44px] text-xs"
                          >
                            <option value="">Keep / Select Later</option>
                            {battingSquad
                              .filter(
                                (p) =>
                                  p.id !== activeMatch.striker_player_id &&
                                  p.id !== activeMatch.non_striker_player_id
                              )
                              .map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.role})
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={scoringDisabled}
                          onClick={() =>
                            handleScoreBall({
                              runsOffBat: 0,
                              isWicket: true,
                              wicketType,
                              nextBatterId: nextBatterId || null,
                            })
                          }
                          className="broadcast-btn-danger min-h-[44px] min-w-[44px] bg-[#DC2626] text-white hover:bg-[#B91C1C]"
                        >
                          Record Wicket
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowWicketPanel(false)}
                          className="broadcast-btn-secondary min-h-[44px] min-w-[44px] text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* MATCH STATE ACTIONS: INJURED SUB & PLAY SUSPENDED (STUMPS) */}
                  {activeMatch.status === "LIVE" && !matchLocked && (
                    <div className="border-t border-[#E2E8F0] pt-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-black uppercase tracking-wider text-[#334155]">
                          Match State · Injury Sub &amp; Stumps
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setShowSubPanel((v) => !v);
                              setShowStumpsPanel(false);
                              if (!subTeamId && activeMatch.batting_team_id) {
                                setSubTeamId(activeMatch.batting_team_id);
                              }
                            }}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-amber-500/55 bg-amber-500/12 px-3.5 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-500/20 disabled:opacity-40 dark:text-amber-200"
                          >
                            <HeartPulse className="h-4 w-4 shrink-0" />
                            <span>Mark Injured &amp; Substitute</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setShowStumpsPanel((v) => !v);
                              setShowSubPanel(false);
                              setStumpsResumeLocal(
                                getDefaultTomorrowISTInputValue()
                              );
                            }}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-amber-500/55 bg-amber-500/12 px-3.5 py-2 text-xs font-bold text-amber-900 transition hover:bg-amber-500/20 disabled:opacity-40 dark:text-amber-200"
                          >
                            <Clock className="h-4 w-4 shrink-0" />
                            <span>Play Suspended — Continue Tomorrow</span>
                          </button>
                        </div>
                      </div>

                      {showSubPanel && (
                        <div className="rounded-xl border border-amber-500/45 bg-amber-500/10 p-4 space-y-3">
                          <p className="text-xs font-black uppercase tracking-wider text-amber-900 dark:text-amber-200">
                            Injured Player Substitution (Preserves Existing Stats)
                          </p>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                                Squad / Team
                              </label>
                              <select
                                value={effectiveSubTeamId}
                                onChange={(e) => {
                                  setSubTeamId(e.target.value);
                                  setSubOutPlayerId("");
                                  setSubInPlayerId("");
                                }}
                                className="broadcast-input min-h-[44px] text-xs"
                              >
                                <option value={activeMatch.team_a_id}>
                                  {teamMap.get(activeMatch.team_a_id)?.name || "Team A"}
                                </option>
                                <option value={activeMatch.team_b_id}>
                                  {teamMap.get(activeMatch.team_b_id)?.name || "Team B"}
                                </option>
                              </select>
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                                Reason
                              </label>
                              <div className="flex flex-wrap gap-1.5">
                                {["Injury", "Concussion Sub", "External Blow"].map(
                                  (preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() => setSubReason(preset)}
                                      className={`min-h-[36px] rounded-lg border px-2.5 text-[11px] font-bold transition ${
                                        subReason === preset
                                          ? "border-amber-600 bg-amber-600 text-white"
                                          : "border-[#E2E8F0] bg-[#FFFFFF] text-[#334155]"
                                      }`}
                                    >
                                      {preset}
                                    </button>
                                  )
                                )}
                              </div>
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                                Injured Player (Subbed Out)
                              </label>
                              <select
                                value={subOutPlayerId}
                                onChange={(e) => {
                                  setSubOutPlayerId(e.target.value);
                                  if (subInPlayerId === e.target.value) {
                                    setSubInPlayerId("");
                                  }
                                }}
                                className="broadcast-input min-h-[44px] text-xs"
                              >
                                <option value="">Select Injured Player</option>
                                {eligibleOutPlayers.map((p) => {
                                  const activeRole =
                                    p.id === activeMatch.striker_player_id
                                      ? " · Striker"
                                      : p.id === activeMatch.non_striker_player_id
                                        ? " · Non-Striker"
                                        : p.id === activeMatch.current_bowler_id
                                          ? " · Bowler"
                                          : "";
                                  return (
                                    <option key={p.id} value={p.id}>
                                      {p.name} ({p.role.replace("_", " ")}
                                      {activeRole})
                                    </option>
                                  );
                                })}
                              </select>
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                                Eligible Substitute (Subbed In)
                              </label>
                              <select
                                value={subInPlayerId}
                                onChange={(e) => setSubInPlayerId(e.target.value)}
                                className="broadcast-input min-h-[44px] text-xs"
                              >
                                <option value="">Select Substitute Player</option>
                                {eligibleInPlayers.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.role.replace("_", " ")})
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                              Custom Reason Note
                            </label>
                            <input
                              value={subReason}
                              onChange={(e) => setSubReason(e.target.value)}
                              maxLength={80}
                              placeholder="e.g. Injury, Concussion Sub"
                              className="broadcast-input min-h-[44px] text-xs"
                            />
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={
                                busy ||
                                !effectiveSubTeamId ||
                                !subOutPlayerId ||
                                !subInPlayerId
                              }
                              onClick={() =>
                                handleLifecycle(
                                  {
                                    action: "SUBSTITUTE_PLAYER",
                                    teamId: effectiveSubTeamId,
                                    outPlayerId: subOutPlayerId,
                                    inPlayerId: subInPlayerId,
                                    reason: subReason.trim() || "Injury",
                                  },
                                  `Substitution recorded: ${
                                    playerMap.get(subInPlayerId)?.name || "Substitute"
                                  } replaces ${
                                    playerMap.get(subOutPlayerId)?.name || "Injured Player"
                                  }.`
                                )
                              }
                              className="broadcast-btn-primary min-h-[44px] min-w-[44px] bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-40"
                            >
                              <HeartPulse className="h-4 w-4" />
                              <span>Confirm Substitution</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowSubPanel(false)}
                              className="broadcast-btn-secondary min-h-[44px] min-w-[44px] text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}

                      {showStumpsPanel && (
                        <div className="rounded-xl border border-amber-500/45 bg-amber-500/10 p-4 space-y-3">
                          <p className="text-xs font-black uppercase tracking-wider text-amber-900 dark:text-amber-200">
                            Suspend Play (Stumps — Continue Tomorrow)
                          </p>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-[11px] font-semibold text-[#334155]">
                                Resume Date &amp; Time (IST · Asia/Kolkata)
                              </label>
                              <input
                                type="datetime-local"
                                value={stumpsResumeLocal}
                                onChange={(e) =>
                                  setStumpsResumeLocal(e.target.value)
                                }
                                className="broadcast-input min-h-[44px] font-mono text-xs tabular-nums"
                              />
                            </div>
                            <div className="flex items-end">
                              <p className="text-xs text-[#334155]">
                                Locks ball-by-ball scoring without deciding the match.
                                Resume tomorrow from exact saved score &amp; crease state.
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                const resumeIso = stumpsResumeLocal
                                  ? `${stumpsResumeLocal}:00+05:30`
                                  : null;
                                void handleLifecycle(
                                  {
                                    action: "SUSPEND_MATCH",
                                    resumeAt: resumeIso,
                                  },
                                  "Play suspended (Stumps). Match will continue tomorrow."
                                );
                              }}
                              className="broadcast-btn-primary min-h-[44px] min-w-[44px] bg-amber-600 text-white hover:bg-amber-700"
                            >
                              <Clock className="h-4 w-4" />
                              <span>Confirm Stumps (Suspend Play)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowStumpsPanel(false)}
                              className="broadcast-btn-secondary min-h-[44px] min-w-[44px] text-xs"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* STAGE 3: INNINGS SWITCH & MATCH COMPLETION */}
                  <div className="border-t border-[#E2E8F0] pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs font-black uppercase tracking-wider text-[#334155]">
                        Stage 3 · Innings &amp; Match Completion
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {activeMatch.current_innings === 1 && !matchLocked && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleLifecycle(
                                { action: "SWITCH_INNINGS" },
                                `2nd Innings started! Target: ${
                                  activeMatch.innings1_runs + 1
                                }`
                              )
                            }
                            className="broadcast-btn-secondary min-h-[44px] min-w-[44px] border-[#1D4ED8]/60 bg-[#1D4ED8]/15 text-[#1D4ED8] hover:bg-[#1D4ED8]/25"
                          >
                            <SkipForward className="h-4 w-4" />
                            <span>Start 2nd Innings</span>
                          </button>
                        )}
                        {activeMatch.status !== "COMPLETED" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setShowCompletePanel((v) => !v)}
                            className="broadcast-btn-primary min-h-[44px] min-w-[44px] bg-[#059669] text-white hover:bg-[#047857]"
                          >
                            <Flag className="h-4 w-4" />
                            <span>Complete Match &amp; Sync Table</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {showCompletePanel && activeMatch.status !== "COMPLETED" && (
                      <div className="mt-4 space-y-3 rounded-xl border border-[#059669]/40 bg-[#059669]/10 p-4">
                        <p className="text-xs font-bold text-[#059669]">
                          Finalize Result: Commits all player match runs &amp; wickets to Career Records and syncs the Points Table &amp; NRR
                        </p>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-[11px] text-[#334155]">
                              Winning Team
                            </label>
                            <select
                              value={winnerOverrideId}
                              onChange={(e) => setWinnerOverrideId(e.target.value)}
                              className="broadcast-input min-h-[44px] text-xs"
                            >
                              <option value="AUTO">
                                Auto-Calculate from Scores
                              </option>
                              <option value={activeMatch.team_a_id}>
                                {teamMap.get(activeMatch.team_a_id)?.name}
                              </option>
                              <option value={activeMatch.team_b_id}>
                                {teamMap.get(activeMatch.team_b_id)?.name}
                              </option>
                              <option value="TIE">Tie / No Result</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-[11px] text-[#334155]">
                              Player of the Match
                            </label>
                            <select
                              value={pomId}
                              onChange={(e) => setPomId(e.target.value)}
                              className="broadcast-input min-h-[44px] text-xs"
                            >
                              <option value="">Optional</option>
                              {matchPlayers.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({p.runs_scored}R / {p.wickets_taken}W)
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <input
                          value={customSummary}
                          onChange={(e) => setCustomSummary(e.target.value)}
                          placeholder="Optional custom result summary (leave blank to auto-generate)"
                          className="broadcast-input min-h-[44px] text-xs"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleLifecycle(
                              {
                                action: "COMPLETE_MATCH",
                                winnerTeamId:
                                  winnerOverrideId === "AUTO"
                                    ? undefined
                                    : winnerOverrideId === "TIE"
                                      ? null
                                      : winnerOverrideId,
                                resultSummary: customSummary,
                                playerOfMatchId: pomId || null,
                              },
                              "Match marked COMPLETED! Points table & player records synchronized."
                            )
                          }
                          className="broadcast-btn-primary min-h-[44px] min-w-[44px] bg-[#059669] text-white hover:bg-[#047857]"
                        >
                          <Trophy className="h-4 w-4" />
                          <span>Confirm Official Result</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Live Ball-by-Ball Commentary Feed */}
                <div className="broadcast-card p-5 lg:col-span-4">
                  <div className="flex items-center gap-2 border-b border-[#E2E8F0] pb-3">
                    <Activity className="h-4 w-4 text-[#1D4ED8]" />
                    <h3 className="text-sm font-black uppercase tracking-wider text-[#0F172A]">
                      Ball-by-Ball Feed
                    </h3>
                  </div>

                  {activeSubstitutions.length > 0 && (
                    <div className="mt-3 space-y-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3">
                      <p className="text-[10px] font-black uppercase tracking-wider text-amber-900 dark:text-amber-200">
                        Recorded Substitutions ({activeSubstitutions.length})
                      </p>
                      {activeSubstitutions.map((s) => (
                        <div
                          key={s.id}
                          className="rounded-lg border border-amber-500/30 bg-white/80 px-2.5 py-1.5 text-[11px] dark:bg-slate-900/70"
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-[10px] font-bold text-amber-800 tabular-nums dark:text-amber-300">
                            <span>
                              {teamMap.get(s.team_id)?.short_code || "SUB"} ·{" "}
                              {s.over_ball} ov
                            </span>
                            <span>{s.reason}</span>
                          </div>
                          <p className="mt-0.5 text-[#0F172A] dark:text-slate-100">
                            <strong>
                              {playerMap.get(s.in_player_id)?.name || "Sub"}
                            </strong>{" "}
                            (Sub for{" "}
                            {playerMap.get(s.out_player_id)?.name || "Injured"})
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 max-h-[500px] space-y-2 overflow-y-auto pr-1">
                    {activeBalls.length === 0 ? (
                      <p className="text-xs text-[#64748B]">
                        No deliveries recorded yet for this match.
                      </p>
                    ) : (
                      [...activeBalls].reverse().map((ball) => (
                        <div
                          key={ball.id}
                          className="broadcast-panel px-3 py-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-bold text-[#1D4ED8]">
                              Inn {ball.innings_number} · {ball.over_number}.
                              {ball.ball_in_over}
                            </span>
                            <span className="font-mono text-[11px] font-bold text-[#334155]">
                              {ball.total_runs_after}/{ball.total_wickets_after}
                            </span>
                          </div>
                          <p className="mt-1 leading-relaxed text-[#334155]">
                            {ball.commentary}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </main>

      {/* Thumb-Friendly Sticky Mobile Scoring Pad (360px–430px) */}
      {showMobilePad && (
        <div
          aria-label="Mobile quick scoring pad"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-[#E2E8F0] bg-[#FFFFFF]/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(15,23,42,0.12)] backdrop-blur-xl lg:hidden"
        >
          <div className="mx-auto max-w-md space-y-2">
            {/* Row 1: Runs Off Bat (0, 1, 2, 3, 4, 6) */}
            <div className="grid grid-cols-6 gap-2">
              {[
                { label: "0", runs: 0, cls: "border-[#E2E8F0] bg-[#EEF2F7] text-[#0F172A]" },
                { label: "1", runs: 1, cls: "border-[#E2E8F0] bg-[#EEF2F7] text-[#0F172A]" },
                { label: "2", runs: 2, cls: "border-[#E2E8F0] bg-[#EEF2F7] text-[#0F172A]" },
                { label: "3", runs: 3, cls: "border-[#E2E8F0] bg-[#EEF2F7] text-[#0F172A]" },
                { label: "4", runs: 4, cls: "border-[#059669]/60 bg-[#059669]/15 text-[#059669]" },
                { label: "6", runs: 6, cls: "border-[#EA580C]/60 bg-[#EA580C]/15 text-[#EA580C]" },
              ].map((key) => (
                <button
                  key={key.label}
                  type="button"
                  disabled={busy || matchLocked}
                  onClick={() =>
                    void handleScoreBall({
                      runsOffBat: key.runs,
                      extraType: "NONE",
                      extraRuns: 0,
                      isWicket: false,
                    })
                  }
                  className={`flex min-h-[44px] items-center justify-center rounded-xl border font-mono text-base font-black tabular-nums transition active:scale-95 disabled:opacity-40 ${key.cls}`}
                >
                  {key.label}
                </button>
              ))}
            </div>

            {/* Row 2: Extras, Wicket & Undo */}
            <div className="grid grid-cols-5 gap-2">
              <button
                type="button"
                disabled={busy || matchLocked}
                onClick={() =>
                  void handleScoreBall({
                    runsOffBat: 0,
                    extraType: "WIDE",
                    extraRuns: 1,
                    isWicket: false,
                  })
                }
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-[#EA580C]/45 bg-[#EA580C]/10 text-xs font-black text-[#C2410C] active:scale-95 disabled:opacity-40"
              >
                Wd
              </button>
              <button
                type="button"
                disabled={busy || matchLocked}
                onClick={() =>
                  void handleScoreBall({
                    runsOffBat: 0,
                    extraType: "NO_BALL",
                    extraRuns: 1,
                    isWicket: false,
                  })
                }
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-[#EA580C]/45 bg-[#EA580C]/10 text-xs font-black text-[#C2410C] active:scale-95 disabled:opacity-40"
              >
                NB
              </button>
              <button
                type="button"
                disabled={busy || matchLocked}
                onClick={() =>
                  void handleScoreBall({
                    runsOffBat: 0,
                    extraType: "LEG_BYE",
                    extraRuns: 1,
                    isWicket: false,
                  })
                }
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] text-xs font-bold text-[#0F172A] active:scale-95 disabled:opacity-40"
              >
                B/LB
              </button>
              <button
                type="button"
                disabled={busy || matchLocked}
                onClick={() => setShowWicketPanel((v) => !v)}
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-[#DC2626]/55 bg-[#DC2626]/15 text-xs font-black text-[#DC2626] active:scale-95 disabled:opacity-40"
              >
                W
              </button>
              <button
                type="button"
                disabled={busy || currentInningsBallCount === 0}
                onClick={handleUndoLastBall}
                aria-label="Undo last delivery"
                className="flex min-h-[44px] items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-bold text-[#334155] active:scale-95 disabled:opacity-40"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}

"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Award,
  Calendar,
  Flame,
  Gavel,
  MapPin,
  Search,
  Sparkles,
  Trophy,
  UserPlus,
  Wallet,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Footer } from "@/components/Footer";
import { LiveMatchCard } from "@/components/LiveMatchCard";
import {
  AnimatedMetricValue,
  MotionTabContent,
  MotionTabPill,
  StaggerContainer,
  StaggerItem,
} from "@/components/MotionPrimitives";
import { Navbar } from "@/components/Navbar";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import {
  calculateNextBidDetails,
  evaluateTeamBidEligibility,
} from "@/lib/auction";
import { formatDateIST } from "@/lib/date-ist";
import { apiFetch, OP_AUCTION_BID, OP_DASHBOARD } from "@/lib/client-api";
import { formatCurrencyINR, formatOvers } from "@/lib/scoring";
import type { DashboardSnapshot, SessionPayload } from "@/types";

interface DashboardClientProps {
  initialSnapshot: DashboardSnapshot;
  session: SessionPayload | null;
}

export function DashboardClient({
  initialSnapshot,
  session,
}: DashboardClientProps) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>(initialSnapshot);
  const [selectedTeamFilter, setSelectedTeamFilter] = useState("ALL");
  const [selectedVenueFilter, setSelectedVenueFilter] = useState("ALL");
  const [selectedDateFilter, setSelectedDateFilter] = useState("");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState("ALL");
  const [leaderboardTab, setLeaderboardTab] = useState<"runs" | "wickets" | "mvp">(
    "runs"
  );
  const [biddingTeamId, setBiddingTeamId] = useState<string>(
    session?.teamId || initialSnapshot.teams[0]?.id || ""
  );
  const [bidBusy, setBidBusy] = useState(false);
  const [bidFeedback, setBidFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const refreshSnapshot = useCallback(async () => {
    try {
      const res = await apiFetch(OP_DASHBOARD, { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as DashboardSnapshot;
        setSnapshot(next);
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  const realtimeStatus = useRealtimeSync(refreshSnapshot);

  const teamMap = useMemo(
    () => new Map(snapshot.teams.map((t) => [t.id, t])),
    [snapshot.teams]
  );

  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [autoExpandDetails, setAutoExpandDetails] = useState(false);

  // Active / Featured Live Match
  const activeMatches = useMemo(
    () =>
      snapshot.matches.filter(
        (m) =>
          m.status === "LIVE" || m.status === "TOSS" || m.status === "INNINGS_BREAK"
      ),
    [snapshot.matches]
  );
  const defaultFeaturedMatch =
    activeMatches[0] ||
    snapshot.matches.find((m) => m.status === "UPCOMING") ||
    snapshot.matches[snapshot.matches.length - 1] ||
    null;
  const featuredMatch =
    (selectedMatchId
      ? snapshot.matches.find((m) => m.id === selectedMatchId)
      : null) || defaultFeaturedMatch;

  // Unique Venues for Filter
  const venues = useMemo(
    () => Array.from(new Set(snapshot.matches.map((m) => m.venue))),
    [snapshot.matches]
  );

  // Filtered Schedule
  const filteredMatches = useMemo(() => {
    return snapshot.matches.filter((m) => {
      if (
        selectedTeamFilter !== "ALL" &&
        m.team_a_id !== selectedTeamFilter &&
        m.team_b_id !== selectedTeamFilter
      ) {
        return false;
      }
      if (selectedVenueFilter !== "ALL" && m.venue !== selectedVenueFilter) {
        return false;
      }
      if (selectedStatusFilter !== "ALL" && m.status !== selectedStatusFilter) {
        return false;
      }
      if (selectedDateFilter) {
        const matchDate = new Date(m.scheduled_at).toISOString().slice(0, 10);
        if (matchDate !== selectedDateFilter) return false;
      }
      return true;
    });
  }, [
    snapshot.matches,
    selectedTeamFilter,
    selectedVenueFilter,
    selectedStatusFilter,
    selectedDateFilter,
  ]);

  // Live Auction State
  const activeAuctionPlayer = useMemo(() => {
    return (
      snapshot.players.find(
        (p) => p.id === snapshot.config.active_auction_player_id
      ) ||
      snapshot.players.find((p) => p.auction_status === "ON_BLOCK") ||
      null
    );
  }, [snapshot.players, snapshot.config.active_auction_player_id]);

  const activePlayerBids = useMemo(() => {
    if (!activeAuctionPlayer) return [];
    return snapshot.auctionBids.filter(
      (b) =>
        b.player_id === activeAuctionPlayer.id &&
        (b.status === "ACTIVE" || b.status === "OUTBID")
    );
  }, [snapshot.auctionBids, activeAuctionPlayer]);

  const highestActiveBid =
    activePlayerBids.find((b) => b.status === "ACTIVE") || activePlayerBids[0] || null;
  const highestBidTeam = highestActiveBid
    ? teamMap.get(highestActiveBid.team_id)
    : null;
  const activeBidCount = activeAuctionPlayer
    ? Math.max(activeAuctionPlayer.bid_count || 0, activePlayerBids.length)
    : 0;
  const nextBidMeta = activeAuctionPlayer
    ? calculateNextBidDetails(
        highestActiveBid ? highestActiveBid.bid_amount : 0,
        activeAuctionPlayer.base_price,
        activeBidCount
      )
    : null;

  // Leaderboards
  const topScorers = useMemo(
    () =>
      [...snapshot.players]
        .filter((p) => p.runs_scored > 0)
        .sort((a, b) => b.runs_scored - a.runs_scored)
        .slice(0, 6),
    [snapshot.players]
  );
  const topWicketTakers = useMemo(
    () =>
      [...snapshot.players]
        .filter((p) => p.wickets_taken > 0)
        .sort((a, b) => b.wickets_taken - a.wickets_taken)
        .slice(0, 6),
    [snapshot.players]
  );
  const topMvps = useMemo(
    () =>
      [...snapshot.players]
        .filter((p) => p.mvp_points > 0)
        .sort((a, b) => b.mvp_points - a.mvp_points)
        .slice(0, 6),
    [snapshot.players]
  );

  const canBid = session && (session.role === "TEAM" || session.role === "ADMIN");
  const activeBidTeamId =
    session?.role === "TEAM" ? session.teamId || "" : biddingTeamId;
  const activeBidEligibility = useMemo(() => {
    if (!activeAuctionPlayer || !activeBidTeamId) return null;
    return evaluateTeamBidEligibility({
      teams: snapshot.teams,
      players: snapshot.players,
      teamId: activeBidTeamId,
      playerRole: activeAuctionPlayer.role,
    });
  }, [activeAuctionPlayer, activeBidTeamId, snapshot.teams, snapshot.players]);

  async function handleQuickBid(increment: number) {
    if (!activeAuctionPlayer || !canBid) return;
    setBidFeedback(null);
    setBidBusy(true);

    const currentAmount = highestActiveBid
      ? highestActiveBid.bid_amount
      : activeAuctionPlayer.base_price - increment;
    const nextBidAmount = Math.max(
      activeAuctionPlayer.base_price,
      currentAmount + increment
    );

    try {
      const res = await apiFetch(OP_AUCTION_BID, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId: activeAuctionPlayer.id,
          teamId: session.role === "TEAM" ? session.teamId : biddingTeamId,
          bidAmount: nextBidAmount,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBidFeedback({ type: "err", text: data.error || "Bid rejected." });
      } else {
        setBidFeedback({
          type: "ok",
          text: `Bid accepted: ${formatCurrencyINR(nextBidAmount)}`,
        });
        await refreshSnapshot();
      }
    } catch {
      setBidFeedback({ type: "err", text: "Failed to submit bid." });
    } finally {
      setBidBusy(false);
    }
  }

  return (
    <div className="min-h-screen pb-14">
      <Navbar
        session={session}
        realtimeStatus={realtimeStatus}
        tournamentName={snapshot.config.tournament_name}
      />

      <main className="mx-auto max-w-7xl space-y-7 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Live Broadcast Hub" },
          ]}
        />

        {/* Hero Header with Lazy-Loaded WebP Stadium Visual */}
        <section className="broadcast-card relative overflow-hidden p-5 sm:p-6">
          <Image
            src="/images/floodlight-stadium.webp"
            alt="Daylight Stadium broadcast atmosphere"
            width={1200}
            height={420}
            loading="lazy"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.08]"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#FFFFFF]/90 via-[#FFFFFF]/75 to-[#F4F6FA]/70" />
          <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#1D4ED8]">
                {snapshot.config.season_label} · {snapshot.config.sport_format}
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
                Live Tournament Broadcast Center
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#334155]">
              <span className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                Teams:{" "}
                <strong className="font-mono tabular-nums text-[#0F172A]">
                  {snapshot.teams.length}/{snapshot.config.max_teams}
                </strong>
              </span>
              <span className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                Format:{" "}
                <strong className="font-mono tabular-nums text-[#1D4ED8]">
                  {snapshot.config.overs_per_innings} Overs
                </strong>
              </span>
              <Link
                href="/register-player"
                className="broadcast-btn-primary px-3.5 py-1.5 text-xs"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Register for Auction</span>
              </Link>
            </div>
          </div>
        </section>

        {/* 1. CURRENT MATCH LIVE CARD */}
        {featuredMatch && (
          <section id="featured-match-section">
            <LiveMatchCard
              key={featuredMatch.id}
              match={featuredMatch}
              teams={snapshot.teams}
              players={snapshot.players}
              recentBalls={snapshot.recentBalls[featuredMatch.id] || []}
              highlightTeamId={session?.teamId}
              defaultDetailsOpen={autoExpandDetails}
            />
          </section>
        )}

        {/* 2. LIVE AUCTION TRACKER & TEAM PURSES */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Active Player on the Block */}
          <div className="broadcast-card p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3.5">
              <div className="flex items-center gap-2">
                <Gavel className="h-5 w-5 text-[#EA580C]" />
                <h2 className="font-display text-base font-bold tracking-tight text-[#0F172A]">
                  Live Franchise Auction Tracker
                </h2>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                  snapshot.config.auction_live && activeAuctionPlayer
                    ? "border-[#EA580C]/70 bg-[#EA580C]/15 text-[#EA580C]"
                    : "border-[#E2E8F0] bg-[#EEF2F7] text-[#64748B]"
                }`}
              >
                <Sparkles className="h-3 w-3 text-[#EA580C]" />
                {activeAuctionPlayer ? "ON THE BLOCK" : "AUCTION STANDBY"}
              </span>
            </div>

            {activeAuctionPlayer ? (
              <div className="mt-4 space-y-4">
                <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#EA580C]/40 bg-gradient-to-br from-[#EA580C]/12 via-[#FFFFFF] to-[#FFFFFF] p-4 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-4">
                    <PlayerAvatar
                      name={activeAuctionPlayer.name}
                      photoUrl={activeAuctionPlayer.photo_url}
                      size="xl"
                      accentColor="#EA580C"
                      className="border-2 shadow-glow-orange"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded border border-[#1D4ED8]/40 bg-[#1D4ED8]/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#1D4ED8]">
                          {activeAuctionPlayer.role.replace("_", " ")}
                        </span>
                        <span className="rounded border border-[#E2E8F0] bg-[#EEF2F7] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#334155]">
                          {activeAuctionPlayer.nationality}
                          {activeAuctionPlayer.age ? ` · Age ${activeAuctionPlayer.age}` : ""}
                        </span>
                      </div>
                      <h3 className="mt-1.5 font-display text-2xl font-bold text-[#0F172A]">
                        {activeAuctionPlayer.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        {activeAuctionPlayer.batting_style} ·{" "}
                        {activeAuctionPlayer.bowling_style}
                      </p>
                      {activeAuctionPlayer.stats_summary && (
                        <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[#334155]">
                          {activeAuctionPlayer.stats_summary}
                        </p>
                      )}
                      <p className="mt-2 text-xs text-[#334155]">
                        Base Price:{" "}
                        <span className="font-mono font-bold text-[#0F172A]">
                          {formatCurrencyINR(activeAuctionPlayer.base_price)}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#EA580C]/55 bg-[#EEF2F7] px-4 py-3 text-left shadow-glow-orange sm:text-right">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-[#EA580C]">
                      Highest Active Bid
                    </p>
                    <p className="mt-1 font-mono text-2xl font-extrabold text-[#0F172A] tabular-nums sm:text-3xl">
                      <AnimatedMetricValue
                        value={
                          highestActiveBid
                            ? formatCurrencyINR(highestActiveBid.bid_amount)
                            : formatCurrencyINR(activeAuctionPlayer.base_price)
                        }
                      />
                    </p>
                    <p className="mt-1 text-xs font-semibold text-[#EA580C]">
                      {highestBidTeam
                        ? `Leading: ${highestBidTeam.name} (${highestBidTeam.short_code})`
                        : "Opening bid available"}
                    </p>
                    {nextBidMeta && (
                      <div className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 font-mono text-[10px] text-[#334155]">
                        <span className="font-bold text-[#EA580C]">
                          Slab: {nextBidMeta.slabRange}
                        </span>
                        <span>·</span>
                        <span>
                          {nextBidMeta.isOpeningBid && nextBidMeta.increment === 0
                            ? `Opening: ${formatCurrencyINR(nextBidMeta.nextBid)}`
                            : `Next Raise: +${formatCurrencyINR(nextBidMeta.increment)} (${formatCurrencyINR(nextBidMeta.nextBid)})`}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Live Quick-Bid Controls for TEAM / ADMIN */}
                {canBid && (
                  <div className="broadcast-panel flex flex-wrap items-center justify-between gap-3 p-3.5">
                    <div className="flex items-center gap-2">
                      {session.role === "ADMIN" ? (
                        <select
                          value={biddingTeamId}
                          onChange={(e) => setBiddingTeamId(e.target.value)}
                          className="broadcast-input w-auto py-1.5 text-xs"
                        >
                          {snapshot.teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              Bid as {t.name} ({formatCurrencyINR(t.purse_remaining)})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs font-semibold text-[#1D4ED8]">
                          Bidding as {teamMap.get(session.teamId || "")?.name}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {activeBidEligibility && !activeBidEligibility.eligible ? (
                        <span className="rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/10 px-3 py-1.5 text-xs font-bold text-[#DC2626]">
                          {activeBidEligibility.statusBadge || activeBidEligibility.reason}
                        </span>
                      ) : (
                        [100000, 250000, 500000].map((inc) => (
                          <button
                            key={inc}
                            disabled={bidBusy}
                            onClick={() => handleQuickBid(inc)}
                            className="rounded-lg border border-[#EA580C]/60 bg-[#EA580C]/15 px-3 py-1.5 font-mono text-xs font-bold text-[#C2410C] transition hover:bg-[#EA580C] hover:text-white disabled:opacity-50"
                          >
                            +{formatCurrencyINR(inc)}
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {bidFeedback && (
                  <p
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                      bidFeedback.type === "ok"
                        ? "border-[#059669]/50 bg-[#059669]/15 text-[#059669]"
                        : "border-[#DC2626]/50 bg-[#DC2626]/15 text-[#DC2626]"
                    }`}
                  >
                    {bidFeedback.text}
                  </p>
                )}

                {/* Recent Bid Ticker */}
                <div>
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                    Live Bid History
                  </p>
                  <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                    {activePlayerBids.length === 0 ? (
                      <p className="text-xs text-[#64748B]">
                        No bids placed yet for this player.
                      </p>
                    ) : (
                      activePlayerBids.slice(0, 6).map((b) => {
                        const bTeam = teamMap.get(b.team_id);
                        return (
                          <div
                            key={b.id}
                            className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] px-3 py-2 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{
                                  backgroundColor:
                                    bTeam?.primary_color || "#38BDF8",
                                }}
                              />
                              <span className="font-semibold text-[#0F172A]">
                                {bTeam?.name || "Team"}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                  b.status === "ACTIVE"
                                    ? "bg-[#059669]/10 text-[#059669]"
                                    : "bg-[#EEF2F7] text-[#64748B]"
                                }`}
                              >
                                {b.status}
                              </span>
                            </div>
                            <span className="font-mono font-bold text-[#EA580C] tabular-nums">
                              {formatCurrencyINR(b.bid_amount)}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-6 rounded-xl border border-dashed border-[#E2E8F0] p-6 text-center text-xs text-[#64748B]">
                No player is currently on the block. An Admin can put the next
                prospect up for bidding from the Admin Command panel.
              </div>
            )}
          </div>

          {/* Remaining Purse Balance for All Teams */}
          <div className="broadcast-card p-5 lg:col-span-5">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3.5">
              <div className="flex items-center gap-2">
                <Wallet className="h-5 w-5 text-[#059669]" />
                <h2 className="font-display text-base font-bold tracking-tight text-[#0F172A]">
                  Franchise Purse Balances
                </h2>
              </div>
              <span className="text-[11px] font-semibold text-[#64748B]">
                Real-time Cap
              </span>
            </div>

            <div className="mt-4 space-y-3.5">
              {snapshot.teams.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-6 text-center text-xs text-[#64748B]">
                  No teams registered yet. Add teams from the Admin panel to view franchise purses.
                </div>
              )}
              {snapshot.teams.map((team) => {
                const pctRemaining =
                  team.purse_limit > 0
                    ? Math.round((team.purse_remaining / team.purse_limit) * 100)
                    : 0;
                const squadCount = snapshot.players.filter(
                  (p) => p.team_id === team.id
                ).length;

                return (
                  <div
                    key={team.id}
                    className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <TeamLogo
                          name={team.name}
                          shortCode={team.short_code}
                          logoUrl={team.logo_url}
                          primaryColor={team.primary_color}
                          size="sm"
                        />
                        <div>
                          <p className="text-xs font-bold text-[#0F172A]">
                            {team.name}
                          </p>
                          <p className="text-[10px] text-[#64748B]">
                            {squadCount} Squad Players · Limit{" "}
                            {formatCurrencyINR(team.purse_limit)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-mono text-sm font-extrabold text-[#059669] tabular-nums">
                          {formatCurrencyINR(team.purse_remaining)}
                        </p>
                        <p className="text-[10px] text-[#64748B]">
                          {pctRemaining}% left
                        </p>
                      </div>
                    </div>
                    <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[#EEF2F7]">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(100, Math.max(2, pctRemaining))}%`,
                          backgroundColor: "#059669",
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. TOURNAMENT STANDINGS (POINTS TABLE) & LEADERBOARDS */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Points Table */}
          <div className="broadcast-card overflow-hidden p-5 lg:col-span-7">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3.5">
              <div className="flex items-center gap-2">
                <Trophy className="h-5 w-5 text-[#1D4ED8]" />
                <h2 className="font-display text-base font-bold tracking-tight text-[#0F172A]">
                  Tournament Points Table
                </h2>
              </div>
              <span className="text-[11px] font-semibold text-[#64748B]">
                Top 4 Qualify · Auto-updated on Match Completion
              </span>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[11px] uppercase tracking-wider text-[#64748B]">
                    <th className="py-2.5 pr-2">#</th>
                    <th className="py-2.5 pr-3">Team</th>
                    <th className="px-2 py-2.5 text-center">P</th>
                    <th className="px-2 py-2.5 text-center">W</th>
                    <th className="px-2 py-2.5 text-center">L</th>
                    <th className="px-2 py-2.5 text-right">NRR</th>
                    <th className="px-2 py-2.5 text-center">Pts</th>
                    <th className="py-2.5 pl-2 text-right">Form</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {snapshot.teams.length === 0 && (
                    <tr>
                      <td
                        colSpan={8}
                        className="py-8 text-center text-xs text-[#64748B]"
                      >
                        No teams registered yet. Standings will populate once teams and matches are added.
                      </td>
                    </tr>
                  )}
                  {snapshot.teams.map((t, index) => (
                    <tr
                      key={t.id}
                      className="transition hover:bg-[#EEF2F7]"
                    >
                      <td className="py-3 pr-2 font-mono font-bold text-[#64748B]">
                        {index + 1}
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-2.5">
                          <TeamLogo
                            name={t.name}
                            shortCode={t.short_code}
                            logoUrl={t.logo_url}
                            primaryColor={t.primary_color}
                            size="xs"
                          />
                          <span className="font-bold text-[#0F172A]">
                            {t.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-3 text-center font-mono tabular-nums text-[#334155]">
                        {t.matches_played}
                      </td>
                      <td className="px-2 py-3 text-center font-mono tabular-nums text-[#059669]">
                        {t.matches_won}
                      </td>
                      <td className="px-2 py-3 text-center font-mono tabular-nums text-[#DC2626]">
                        {t.matches_lost}
                      </td>
                      <td
                        className={`px-2 py-3 text-right font-mono tabular-nums ${
                          t.net_run_rate >= 0
                            ? "text-[#059669]"
                            : "text-[#DC2626]"
                        }`}
                      >
                        {t.net_run_rate >= 0 ? "+" : ""}
                        {Number(t.net_run_rate).toFixed(3)}
                      </td>
                      <td className="px-2 py-3 text-center font-mono text-sm font-black text-[#1D4ED8] tabular-nums">
                        {t.points}
                      </td>
                      <td className="py-3 pl-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          {(t.recent_form || []).slice(-5).map((f, i) => (
                            <span
                              key={i}
                              className={`inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-black ${
                                f === "W"
                                  ? "bg-[#059669]/10 text-[#059669]"
                                  : f === "L"
                                    ? "bg-[#DC2626]/10 text-[#DC2626]"
                                    : "bg-[#EEF2F7] text-[#334155]"
                              }`}
                            >
                              {f}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Tournament Leaderboards */}
          <div className="broadcast-card p-5 lg:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3.5">
              <div className="flex items-center gap-2">
                <Award className="h-5 w-5 text-[#EA580C]" />
                <h2 className="font-display text-base font-bold tracking-tight text-[#0F172A]">
                  Tournament Records
                </h2>
              </div>
              <div className="flex rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-0.5 text-[11px] font-bold">
                {(
                  [
                    { id: "runs", label: "Top Scorers" },
                    { id: "wickets", label: "Wickets" },
                    { id: "mvp", label: "MVP" },
                  ] as const
                ).map((tab) => {
                  const active = leaderboardTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setLeaderboardTab(tab.id)}
                      className={`relative rounded-md px-2.5 py-1 transition ${
                        active
                          ? "text-white"
                          : "text-[#64748B] hover:text-[#0F172A]"
                      }`}
                    >
                      {active && (
                        <MotionTabPill
                          layoutId="dashboard-leaderboard-tab"
                          className="absolute inset-0 rounded-md bg-[#1D4ED8]"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <MotionTabContent tabKey={leaderboardTab} className="mt-3.5">
              <StaggerContainer className="space-y-2.5">
              {(leaderboardTab === "runs"
                ? topScorers
                : leaderboardTab === "wickets"
                  ? topWicketTakers
                  : topMvps
              ).length === 0 && (
                <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-6 text-center text-xs text-[#64748B]">
                  No player statistics recorded yet.
                </div>
              )}
              {(leaderboardTab === "runs"
                ? topScorers
                : leaderboardTab === "wickets"
                  ? topWicketTakers
                  : topMvps
              ).map((p, idx) => {
                const pTeam = p.team_id ? teamMap.get(p.team_id) : null;
                const rec = snapshot.playerTournamentRecords?.[p.id];
                const totalRuns = rec ? rec.runs : p.runs_scored;
                const totalWickets = rec ? rec.wickets : p.wickets_taken;
                const totalBallsFaced = rec ? rec.balls_faced : p.balls_faced;
                const totalFours = rec ? rec.fours : p.fours;
                const totalSixes = rec ? rec.sixes : p.sixes;
                const highestScore = rec ? rec.highest_score : p.highest_score;
                const bestBowling = rec ? rec.best_bowling : p.best_bowling;
                const matchesPlayed = rec ? rec.matches_played : p.matches_played;
                const oversBowledBalls = rec
                  ? rec.overs_bowled_balls
                  : p.overs_bowled_balls;
                const mvpPoints = rec ? rec.mvp_points : p.mvp_points;
                const sr =
                  totalBallsFaced > 0
                    ? ((totalRuns / totalBallsFaced) * 100).toFixed(1)
                    : "0.0";
                return (
                  <StaggerItem
                    key={p.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-black ${
                          idx === 0
                            ? "bg-[#EA580C] text-white shadow-glow-orange"
                            : "bg-[#FFFFFF] border border-[#E2E8F0] text-[#334155]"
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <PlayerAvatar
                        name={p.name}
                        photoUrl={p.photo_url}
                        size="sm"
                        accentColor={pTeam?.primary_color || "#1D4ED8"}
                      />
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 truncate text-xs font-bold text-[#0F172A]">
                          <span className="truncate">{p.name}</span>
                          {idx === 0 && (
                            <Flame className="h-3.5 w-3.5 shrink-0 text-[#EA580C]" />
                          )}
                        </p>
                        <p className="truncate text-[10px] text-[#64748B]">
                          {pTeam?.name || "Free Agent"} ·{" "}
                          {p.role.replace("_", " ")} · {matchesPlayed}M
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      {leaderboardTab === "runs" && (
                        <>
                          <p className="font-mono text-sm font-black text-[#EA580C] tabular-nums">
                            {totalRuns} Runs{" "}
                            <span className="text-xs font-bold text-[#DC2626]">
                              · {totalWickets} Wkts
                            </span>
                          </p>
                          <p className="font-mono text-[10px] text-[#64748B] tabular-nums">
                            HS {highestScore} · SR {sr} · {totalFours}×4{" "}
                            {totalSixes}×6
                          </p>
                        </>
                      )}
                      {leaderboardTab === "wickets" && (
                        <>
                          <p className="font-mono text-sm font-black text-[#DC2626] tabular-nums">
                            {totalWickets} Wkts{" "}
                            <span className="text-xs font-bold text-[#EA580C]">
                              · {totalRuns} Runs
                            </span>
                          </p>
                          <p className="font-mono text-[10px] text-[#64748B] tabular-nums">
                            {formatOvers(oversBowledBalls)} ov · Best{" "}
                            {bestBowling}
                          </p>
                        </>
                      )}
                      {leaderboardTab === "mvp" && (
                        <>
                          <p className="font-mono text-sm font-black text-[#1D4ED8] tabular-nums">
                            {mvpPoints.toFixed(1)} pts
                          </p>
                          <p className="font-mono text-[10px] text-[#64748B] tabular-nums">
                            {totalRuns} Runs · {totalWickets} Wkts · HS{" "}
                            {highestScore}
                          </p>
                        </>
                      )}
                    </div>
                  </StaggerItem>
                );
              })}
              </StaggerContainer>
            </MotionTabContent>
          </div>
        </section>

        {/* 4. UPCOMING MATCHES & FILTERABLE SCHEDULE */}
        <section className="broadcast-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
            <div className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-[#1D4ED8]" />
              <h2 className="font-display text-base font-bold tracking-tight text-[#0F172A]">
                Match Schedule &amp; Results
              </h2>
            </div>

            {/* Filters: Team, Venue, Date, Status */}
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
              <select
                aria-label="Filter by team"
                value={selectedTeamFilter}
                onChange={(e) => setSelectedTeamFilter(e.target.value)}
                className="broadcast-input w-full py-1.5 text-xs sm:w-auto"
              >
                <option value="ALL">All Teams</option>
                {snapshot.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by venue"
                value={selectedVenueFilter}
                onChange={(e) => setSelectedVenueFilter(e.target.value)}
                className="broadcast-input w-full py-1.5 text-xs sm:w-auto"
              >
                <option value="ALL">All Venues</option>
                {venues.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by status"
                value={selectedStatusFilter}
                onChange={(e) => setSelectedStatusFilter(e.target.value)}
                className="broadcast-input w-full py-1.5 text-xs sm:w-auto"
              >
                <option value="ALL">All Statuses</option>
                <option value="LIVE">LIVE</option>
                <option value="TOSS">TOSS</option>
                <option value="UPCOMING">UPCOMING</option>
                <option value="COMPLETED">COMPLETED</option>
              </select>

              <input
                type="date"
                aria-label="Filter by date"
                value={selectedDateFilter}
                onChange={(e) => setSelectedDateFilter(e.target.value)}
                className="broadcast-input w-full py-1.5 text-xs sm:w-auto"
              />

              {(selectedTeamFilter !== "ALL" ||
                selectedVenueFilter !== "ALL" ||
                selectedStatusFilter !== "ALL" ||
                selectedDateFilter) && (
                <button
                  onClick={() => {
                    setSelectedTeamFilter("ALL");
                    setSelectedVenueFilter("ALL");
                    setSelectedStatusFilter("ALL");
                    setSelectedDateFilter("");
                  }}
                  className="text-xs font-semibold text-[#1D4ED8] hover:text-[#1D4ED8]"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
            {filteredMatches.length === 0 ? (
              <div className="col-span-full flex items-center justify-center gap-2 rounded-xl border border-dashed border-[#E2E8F0] p-8 text-xs text-[#64748B]">
                <Search className="h-4 w-4" />
                <span>No fixtures match the active filters.</span>
              </div>
            ) : (
              filteredMatches.map((m) => {
                const inn1Id = m.innings1_team_id || m.team_a_id;
                const inn2Id =
                  m.innings2_team_id ||
                  (inn1Id === m.team_a_id ? m.team_b_id : m.team_a_id);
                const firstTeam = teamMap.get(inn1Id);
                const secondTeam = teamMap.get(inn2Id);
                const hasStarted =
                  m.status !== "UPCOMING" &&
                  (m.innings1_balls > 0 || m.innings1_runs > 0 || Boolean(m.innings1_team_id));
                const isSelected = featuredMatch?.id === m.id;
                const dateObj = new Date(m.scheduled_at);

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedMatchId(m.id);
                      setAutoExpandDetails(true);
                      document
                        .getElementById("featured-match-section")
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className={`broadcast-panel flex flex-col justify-between p-4 text-left transition ${
                      isSelected
                        ? "border-[#1D4ED8] ring-1 ring-[#1D4ED8]/60"
                        : "hover:border-[#E2E8F0]"
                    }`}
                  >
                    <div className="w-full">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#64748B]">
                          {m.title}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-black uppercase ${
                            m.status === "LIVE"
                              ? "bg-[#EA580C]/20 text-[#EA580C]"
                              : m.status === "COMPLETED"
                                ? "bg-[#059669]/15 text-[#059669]"
                                : m.status === "TOSS"
                                  ? "bg-[#EA580C]/15 text-[#EA580C]"
                                  : "bg-[#1D4ED8]/20 text-[#1D4ED8]"
                          }`}
                        >
                          {m.status}
                        </span>
                      </div>

                      <div className="mt-3 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: firstTeam?.primary_color || "#38BDF8",
                              }}
                            />
                            <span className="truncate font-bold text-[#0F172A]">
                              {firstTeam?.name || "Team 1"}
                            </span>
                            {hasStarted && (
                              <span className="shrink-0 rounded bg-[#1D4ED8]/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#1D4ED8]">
                                INN 1
                              </span>
                            )}
                          </div>
                          {hasStarted && (
                            <span className="shrink-0 font-mono text-xs font-bold text-[#0F172A] tabular-nums">
                              {m.innings1_runs}/{m.innings1_wickets} (
                              {formatOvers(m.innings1_balls)})
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 text-sm">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{
                                backgroundColor: secondTeam?.primary_color || "#DC2626",
                              }}
                            />
                            <span className="truncate font-bold text-[#0F172A]">
                              {secondTeam?.name || "Team 2"}
                            </span>
                            {hasStarted && (
                              <span className="shrink-0 rounded bg-[#EA580C]/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#EA580C]">
                                INN 2
                              </span>
                            )}
                          </div>
                          {hasStarted && (m.innings2_balls > 0 || m.current_innings === 2) && (
                            <span className="shrink-0 font-mono text-xs font-bold text-[#0F172A] tabular-nums">
                              {m.innings2_runs}/{m.innings2_wickets} (
                              {formatOvers(m.innings2_balls)})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 w-full border-t border-[#E2E8F0] pt-2.5 text-[11px] text-[#64748B]">
                      {m.result_summary ? (
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold text-[#059669]">
                            {m.result_summary}
                          </p>
                          <span className="shrink-0 font-semibold text-[#1D4ED8]">
                            Scoreboard
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 truncate">
                            <MapPin className="h-3 w-3 shrink-0 text-[#1D4ED8]" />
                            <span className="truncate">{m.venue}</span>
                          </span>
                          <span className="shrink-0 font-mono">
                            {formatDateIST(dateObj)}
                          </span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

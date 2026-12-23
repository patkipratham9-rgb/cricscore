"use client";

import { useCallback, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Flag,
  Gavel,
  History,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  TrendingUp,
  User,
  Users,
  Wallet,
  XCircle,
} from "lucide-react";
import Image from "next/image";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Footer } from "@/components/Footer";
import { AnimatedMetricValue } from "@/components/MotionPrimitives";
import { Navbar } from "@/components/Navbar";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
import { notifyLiveUpdate, useRealtimeSync } from "@/hooks/useRealtimeSync";
import {
  calculateNextBidDetails,
  type HighBandStep,
  type LowBandStep,
} from "@/lib/auction";
import {
  apiFetch,
  OP_AUCTION_CONSOLE,
  OP_AUCTION_CONSOLE_BID,
  OP_AUCTION_HAMMER,
  OP_AUCTION_STAGE,
  OP_AUCTION_STATUS,
} from "@/lib/client-api";
import { formatCurrencyINR } from "@/lib/scoring";
import type { AuctionConsoleSnapshot } from "@/lib/store";
import type { PlayerRecord, SessionPayload } from "@/types";

interface AuctionConsoleClientProps {
  session: SessionPayload;
  initialSnapshot: AuctionConsoleSnapshot;
}

type PoolFilter = "ALL" | "AVAILABLE" | "SOLD" | "UNSOLD";

export function AuctionConsoleClient({
  session,
  initialSnapshot,
}: AuctionConsoleClientProps) {
  const [snapshot, setSnapshot] = useState<AuctionConsoleSnapshot>(initialSnapshot);
  const [poolFilter, setPoolFilter] = useState<PoolFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [customIncrementInput, setCustomIncrementInput] = useState("");
  const [lowBandStep, setLowBandStep] = useState<LowBandStep>(50_000);
  const [highBandStep, setHighBandStep] = useState<HighBandStep>(250_000);
  const [openingRaise, setOpeningRaise] = useState(false);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{
    type: "ok" | "err" | "sold" | "unsold";
    text: string;
  } | null>(null);

  const customIncrement = useMemo(() => {
    const parsed = Number(customIncrementInput.replace(/[^0-9]/g, ""));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [customIncrementInput]);

  const refreshConsole = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (customIncrement) params.set("customIncrement", String(customIncrement));
      params.set("lowBandStep", String(lowBandStep));
      params.set("highBandStep", String(highBandStep));
      if (openingRaise) params.set("openingRaise", "true");
      const qs = params.toString();
      const res = await apiFetch(OP_AUCTION_CONSOLE, {
        query: qs || undefined,
        cache: "no-store",
      });
      if (res.ok) {
        const next = (await res.json()) as AuctionConsoleSnapshot;
        setSnapshot(next);
      }
    } catch {
      // ignore transient network errors
    }
  }, [customIncrement, lowBandStep, highBandStep, openingRaise]);

  const realtimeStatus = useRealtimeSync(refreshConsole);

  const teamMap = useMemo(
    () => new Map(snapshot.teams.map((t) => [t.id, t])),
    [snapshot.teams]
  );

  const activePlayer = snapshot.activePlayer;
  const highestActiveBid = snapshot.highestActiveBid;
  const leadingTeam = highestActiveBid
    ? teamMap.get(highestActiveBid.team_id)
    : null;

  // Compute live next bid preview client-side whenever slab toggles or customIncrement change
  const nextBidDetails = useMemo(() => {
    if (!activePlayer) return null;
    return calculateNextBidDetails(
      highestActiveBid ? highestActiveBid.bid_amount : 0,
      activePlayer.base_price,
      snapshot.activeBidCount,
      {
        customIncrement,
        lowBandStep,
        highBandStep,
        openingRaise,
      }
    );
  }, [
    activePlayer,
    highestActiveBid,
    snapshot.activeBidCount,
    customIncrement,
    lowBandStep,
    highBandStep,
    openingRaise,
  ]);

  // Pool Counts
  const poolCounts = useMemo(() => {
    const available = snapshot.players.filter(
      (p) =>
        p.auction_status === "POOL" ||
        p.auction_status === "UPCOMING" ||
        p.auction_status === "ON_BLOCK"
    ).length;
    const sold = snapshot.players.filter((p) => p.auction_status === "SOLD").length;
    const unsold = snapshot.players.filter(
      (p) => p.auction_status === "UNSOLD"
    ).length;
    return { all: snapshot.players.length, available, sold, unsold };
  }, [snapshot.players]);

  const filteredPlayers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snapshot.players.filter((p) => {
      if (
        poolFilter === "AVAILABLE" &&
        p.auction_status !== "POOL" &&
        p.auction_status !== "UPCOMING" &&
        p.auction_status !== "ON_BLOCK"
      ) {
        return false;
      }
      if (poolFilter === "SOLD" && p.auction_status !== "SOLD") return false;
      if (poolFilter === "UNSOLD" && p.auction_status !== "UNSOLD") return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.role.toLowerCase().includes(q) &&
        !p.nationality.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [snapshot.players, poolFilter, searchQuery]);

  function notify(type: "ok" | "err" | "sold" | "unsold", text: string) {
    setBanner({ type, text });
    setTimeout(() => {
      setBanner((cur) => (cur?.text === text ? null : cur));
    }, 5000);
  }

  async function handleStagePlayer(player: PlayerRecord) {
    setBusy(true);
    try {
      const res = await apiFetch(OP_AUCTION_STAGE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: player.id }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setSnapshot(out.snapshot);
      notifyLiveUpdate("auction");
      notify(
        "ok",
        `${player.name} is now ON THE BLOCK starting at ${formatCurrencyINR(
          player.base_price
        )}!`
      );
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Failed to stage player.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePlaceBid(teamId: string) {
    if (!activePlayer) return;
    setBusy(true);
    try {
      const res = await apiFetch(OP_AUCTION_CONSOLE_BID, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId: activePlayer.id,
          teamId,
          customIncrement,
          lowBandStep,
          highBandStep,
          openingRaise,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setSnapshot(out.snapshot);
      notifyLiveUpdate("auction");
      const tName = teamMap.get(teamId)?.name || "Team";
      notify(
        "ok",
        out.incrementApplied > 0
          ? `Bid #${out.bidCount}: ${tName} bid ${formatCurrencyINR(
              out.bid.bid_amount
            )} (+${formatCurrencyINR(out.incrementApplied)} · ${out.tierLabel})`
          : `Opening Bid (#${out.bidCount}): ${tName} locked at ${formatCurrencyINR(
              out.bid.bid_amount
            )} (${out.tierLabel})`
      );
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Bid rejected.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUndoLastBid() {
    if (!activePlayer) return;
    setBusy(true);
    try {
      const res = await apiFetch(OP_AUCTION_CONSOLE_BID, {
        query: { playerId: activePlayer.id },
        method: "DELETE",
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setSnapshot(out.snapshot);
      notifyLiveUpdate("auction");
      notify(
        "ok",
        `Reverted bid of ${formatCurrencyINR(
          out.undoneBid.bid_amount
        )}. Active bid count is now #${out.bidCount}.`
      );
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Undo failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleHammer(outcome: "SOLD" | "UNSOLD") {
    if (!activePlayer) return;
    setBusy(true);
    try {
      const res = await apiFetch(OP_AUCTION_HAMMER, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId: activePlayer.id,
          outcome,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setSnapshot(out.snapshot);
      notifyLiveUpdate("auction");
      if (outcome === "SOLD") {
        const winnerName = leadingTeam?.name || "Winning Franchise";
        notify(
          "sold",
          `HAMMER DOWN: ${activePlayer.name} SOLD to ${winnerName} for ${formatCurrencyINR(
            highestActiveBid?.bid_amount || 0
          )}. Purse deducted atomically.`
        );
      } else {
        notify(
          "unsold",
          `${activePlayer.name} marked UNSOLD and moved to the re-auction pool.`
        );
      }
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Hammer action failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleAuctionStatus(action: "END" | "REOPEN") {
    setBusy(true);
    try {
      const res = await apiFetch(OP_AUCTION_STATUS, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setSnapshot(out.snapshot);
      notifyLiveUpdate("auction");
      if (action === "END") {
        notify(
          "sold",
          "Auction concluded. Every team can now download their official player list from the Team Portal."
        );
      } else {
        notify("ok", "Auction reopened. You can now stage additional or unsold players.");
      }
    } catch (err) {
      notify(
        "err",
        err instanceof Error ? err.message : "Could not update auction status."
      );
    } finally {
      setBusy(false);
    }
  }

  const auctionCompleted =
    !activePlayer &&
    (!snapshot.config.auction_live ||
      (poolCounts.available === 0 && (poolCounts.sold > 0 || poolCounts.unsold > 0)));

  const activeSlabIndex = nextBidDetails?.slabIndex ?? 1;

  return (
    <div className="min-h-screen pb-16">
      <Navbar
        session={session}
        realtimeStatus={realtimeStatus}
        tournamentName={snapshot.config.tournament_name}
      />

      <main className="mx-auto max-w-7xl space-y-6 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Live Auction Console" },
          ]}
        />

        {/* Console Header (Crisp Daylight Stadium card) */}
        <section className="broadcast-card relative overflow-hidden p-5 sm:p-6">
          <Image
            src="/images/auction-stage.webp"
            alt="Daylight Stadium live franchise auction stage"
            width={1200}
            height={420}
            loading="lazy"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-[0.06]"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#FFFFFF]/95 via-[#FFFFFF]/88 to-[#F4F6FA]/80" />
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#EA580C]">
                Live Franchise Auction Controller Deck · Atomic Purse Engine
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
                Live Auction Console
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-[#64748B] shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                Teams:{" "}
                <strong className="font-mono tabular-nums text-[#0F172A]">
                  {snapshot.teams.length}
                </strong>
              </span>
              <span className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-[#64748B] shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                Sold:{" "}
                <strong className="font-mono tabular-nums text-[#059669]">
                  {poolCounts.sold}/{poolCounts.all}
                </strong>
              </span>
              <span className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-[#64748B] shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                Unsold:{" "}
                <strong className="font-mono tabular-nums text-[#DC2626]">
                  {poolCounts.unsold}
                </strong>
              </span>

              {auctionCompleted ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleAuctionStatus("REOPEN")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#059669] px-3.5 py-1.5 text-xs font-bold text-white shadow-[0_2px_8px_rgba(5,150,105,0.25)] transition hover:bg-[#047857] disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Reopen Auction</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy || Boolean(activePlayer)}
                  title={
                    activePlayer
                      ? "Finish the active player on the block before ending the auction"
                      : "Conclude the auction so teams can download their official player lists"
                  }
                  onClick={() => void handleToggleAuctionStatus("END")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#EA580C] bg-[#EA580C] px-3.5 py-1.5 text-xs font-bold text-white shadow-[0_2px_8px_rgba(234,88,12,0.25)] transition hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:border-[#E2E8F0] disabled:bg-[#EEF2F7] disabled:text-[#64748B] disabled:shadow-none"
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>End Auction</span>
                </button>
              )}
            </div>
          </div>
          {auctionCompleted && (
            <div className="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#059669]/40 bg-[#059669]/10 px-3.5 py-2 text-xs text-[#059669]">
              <span className="inline-flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-[#059669]" />
                The auction has ended. All franchises can now download their official acquired player list (CSV &amp; PDF) in the Team Portal.
              </span>
            </div>
          )}
        </section>

        {/* Live Feedback Banner */}
        {banner && (
          <div
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-bold shadow-lg ${
              banner.type === "sold"
                ? "border-[#1D4ED8] bg-gradient-to-r from-[#1D4ED8]/15 via-[#1D4ED8]/10 to-[#FFFFFF] text-[#0F172A] shadow-glow"
                : banner.type === "unsold"
                  ? "border-[#EA580C]/40 bg-[#EA580C]/10 text-[#EA580C]"
                  : banner.type === "err"
                    ? "border-[#DC2626]/45 bg-[#DC2626]/10 text-[#DC2626]"
                    : "border-[#1D4ED8]/60 bg-[#1D4ED8]/70 text-[#0F172A]"
            }`}
          >
            {banner.type === "err" ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#DC2626]" />
            ) : banner.type === "sold" ? (
              <Gavel className="h-4 w-4 shrink-0 text-[#1D4ED8]" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1D4ED8]" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        {/* 1. LIVE AUCTION STAGE & TIERED INCREMENT ENGINE */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="broadcast-card relative overflow-hidden p-5 sm:p-6 lg:col-span-8">
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-1.5"
              style={{
                background:
                  "linear-gradient(90deg, #2563EB 0%, #F97316 55%, #10B981 100%)",
              }}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3.5">
              <div className="flex items-center gap-2">
                <Gavel className="h-5 w-5 text-[#EA580C]" />
                <h2 className="font-display text-base font-bold text-[#0F172A]">
                  Active Auction Stage
                </h2>
              </div>

              {activePlayer && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md border border-[#EA580C]/70 bg-[#EA580C]/15 px-3 py-0.5 font-mono text-[11px] font-black text-[#EA580C]">
                    BID COUNT: #{snapshot.activeBidCount}
                  </span>
                  <button
                    type="button"
                    disabled={busy || !highestActiveBid}
                    onClick={handleUndoLastBid}
                    className="broadcast-btn-danger py-1 px-2.5 text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Undo Last Bid</span>
                  </button>
                </div>
              )}
            </div>

            {activePlayer && nextBidDetails ? (
              <div className="mt-5 space-y-5">
                {/* Player Spotlight + Live Price Readout */}
                <div className="flex flex-col justify-between gap-5 rounded-2xl border border-[#EA580C]/45 bg-gradient-to-br from-[#EA580C]/12 via-[#FFFFFF] to-[#FFFFFF] p-5 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-4">
                    <PlayerAvatar
                      name={activePlayer.name}
                      photoUrl={activePlayer.photo_url}
                      size="xl"
                      accentColor="#EA580C"
                      className="border-2 shadow-glow-orange"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-[#1D4ED8] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                          {activePlayer.role.replace("_", " ")}
                        </span>
                        <span className="text-xs font-semibold text-[#334155]">
                          {activePlayer.nationality}
                          {activePlayer.age ? ` · Age ${activePlayer.age}` : ""}
                          {activePlayer.jersey_number !== null
                            ? ` · #${activePlayer.jersey_number}`
                            : ""}
                        </span>
                      </div>
                      <h3 className="mt-1.5 font-display text-2xl font-bold text-[#0F172A] sm:text-3xl">
                        {activePlayer.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        {activePlayer.batting_style} · {activePlayer.bowling_style}
                      </p>
                      {activePlayer.stats_summary && (
                        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#334155]">
                          {activePlayer.stats_summary}
                        </p>
                      )}
                      <p className="mt-2 text-xs text-[#334155]">
                        Base Price:{" "}
                        <strong className="font-mono text-[#0F172A]">
                          {formatCurrencyINR(activePlayer.base_price)}
                        </strong>{" "}
                        · Career:{" "}
                        <strong className="font-mono text-[#059669]">
                          {activePlayer.runs_scored}R / {activePlayer.wickets_taken}W
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 rounded-xl border border-[#EA580C]/50 bg-[#EEF2F7] px-5 py-3.5 text-left shadow-glow-orange sm:text-right">
                    <p className="whitespace-nowrap text-[10px] font-bold uppercase tracking-widest text-[#EA580C]">
                      {highestActiveBid ? "Current Highest Bid" : "Opening Base Price"}
                    </p>
                    <p className="mt-1 whitespace-nowrap font-mono text-3xl font-extrabold text-[#0F172A] tabular-nums sm:text-4xl">
                      <AnimatedMetricValue
                        value={formatCurrencyINR(
                          highestActiveBid
                            ? highestActiveBid.bid_amount
                            : activePlayer.base_price
                        )}
                      />
                    </p>
                    <p className="mt-1 text-xs font-bold text-[#EA580C]">
                      {leadingTeam
                        ? `Leading: ${leadingTeam.name} (${leadingTeam.short_code})`
                        : "Awaiting Opening Bid"}
                    </p>
                  </div>
                </div>

                {/* INR Price-Band Bid Increment Engine */}
                <div className="broadcast-panel p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-[#EA580C]" />
                      <span className="text-xs font-black uppercase tracking-wider text-[#0F172A]">
                        Price-Band Bid Increment Engine
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md border border-[#EA580C]/60 bg-[#EA580C]/15 px-2.5 py-1 font-mono text-[11px] font-bold text-[#EA580C]">
                        Current Slab: {nextBidDetails.slabRange}
                      </span>
                      <span className="rounded-md border border-[#1D4ED8]/60 bg-[#1D4ED8]/20 px-2.5 py-1 font-mono text-[11px] font-bold text-[#0F172A] tabular-nums">
                        {nextBidDetails.isOpeningBid && nextBidDetails.increment === 0
                          ? `Opening Bid: ${formatCurrencyINR(nextBidDetails.nextBid)} (Base)`
                          : `Next Raise: +${formatCurrencyINR(nextBidDetails.increment)} -> ${formatCurrencyINR(nextBidDetails.nextBid)}`}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {[
                      {
                        slab: 1,
                        range: "Up to ₹10L",
                        step:
                          lowBandStep === 25_000 ? "+₹25,000" : "+₹50,000",
                        active: !customIncrement && activeSlabIndex === 1,
                      },
                      {
                        slab: 2,
                        range: "₹10L – ₹20L",
                        step: "+₹1,00,000",
                        active: !customIncrement && activeSlabIndex === 2,
                      },
                      {
                        slab: 3,
                        range: "₹20L – ₹50L",
                        step: "+₹2,00,000",
                        active: !customIncrement && activeSlabIndex === 3,
                      },
                      {
                        slab: 4,
                        range: "Above ₹50L",
                        step:
                          highBandStep === 500_000
                            ? "+₹5,00,000"
                            : "+₹2,50,000",
                        active: !customIncrement && activeSlabIndex === 4,
                      },
                    ].map((s) => (
                      <div
                        key={s.slab}
                        className={`rounded-lg border px-3 py-2 text-center transition ${
                          s.active
                            ? "border-[#EA580C] bg-[#EA580C]/15 shadow-glow-orange"
                            : "border-[#E2E8F0] bg-[#EEF2F7] opacity-75"
                        }`}
                      >
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#334155]">
                          {s.range}
                        </p>
                        <p
                          className={`mt-0.5 font-mono text-xs font-black tabular-nums ${
                            s.active ? "text-[#EA580C]" : "text-[#0F172A]"
                          }`}
                        >
                          {s.step}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Controller Slab Toggles & Optional Custom Override */}
                  <div className="grid grid-cols-1 gap-3 border-t border-[#E2E8F0] pt-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                        Opening Bid Mode
                      </span>
                      <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-0.5 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setOpeningRaise(false)}
                          className={`rounded-md py-1 transition ${
                            !openingRaise
                              ? "bg-[#1D4ED8] text-white"
                              : "text-[#64748B] hover:text-[#0F172A]"
                          }`}
                        >
                          Base Price
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpeningRaise(true)}
                          className={`rounded-md py-1 transition ${
                            openingRaise
                              ? "bg-[#1D4ED8] text-white"
                              : "text-[#64748B] hover:text-[#0F172A]"
                          }`}
                        >
                          +₹50K
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                        Up to ₹10L Step
                      </span>
                      <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-0.5 font-mono text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setLowBandStep(50_000)}
                          className={`rounded-md py-1 transition ${
                            lowBandStep === 50_000
                              ? "bg-[#1D4ED8] text-white"
                              : "text-[#64748B] hover:text-[#0F172A]"
                          }`}
                        >
                          +₹50K
                        </button>
                        <button
                          type="button"
                          onClick={() => setLowBandStep(25_000)}
                          className={`rounded-md py-1 transition ${
                            lowBandStep === 25_000
                              ? "bg-[#1D4ED8] text-white"
                              : "text-[#64748B] hover:text-[#0F172A]"
                          }`}
                        >
                          +₹25K
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                        Above ₹50L Step
                      </span>
                      <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-0.5 font-mono text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setHighBandStep(250_000)}
                          className={`rounded-md py-1 transition ${
                            highBandStep === 250_000
                              ? "bg-[#1D4ED8] text-white"
                              : "text-[#64748B] hover:text-[#0F172A]"
                          }`}
                        >
                          +₹2.5L
                        </button>
                        <button
                          type="button"
                          onClick={() => setHighBandStep(500_000)}
                          className={`rounded-md py-1 transition ${
                            highBandStep === 500_000
                              ? "bg-[#1D4ED8] text-white"
                              : "text-[#64748B] hover:text-[#0F172A]"
                          }`}
                        >
                          +₹5L
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                        Custom Override (₹)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          step={25000}
                          value={customIncrementInput}
                          onChange={(e) => setCustomIncrementInput(e.target.value)}
                          placeholder="Auto slab"
                          className="broadcast-input w-full py-1 font-mono text-xs"
                        />
                        {customIncrement && (
                          <button
                            type="button"
                            onClick={() => setCustomIncrementInput("")}
                            className="shrink-0 text-[11px] font-bold text-[#EA580C] hover:text-[#0F172A]"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Hammer Controls: SOLD / UNSOLD */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    disabled={busy || !highestActiveBid}
                    onClick={() => handleHammer("SOLD")}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#047857] px-4 py-3.5 text-sm font-black uppercase tracking-wider text-white shadow-glow-emerald transition hover:bg-[#065F46] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Gavel className="h-4 w-4" />
                    <span>
                      HAMMER SOLD{" "}
                      {highestActiveBid && leadingTeam
                        ? `TO ${leadingTeam.short_code} (${formatCurrencyINR(
                            highestActiveBid.bid_amount
                          )})`
                        : "(Needs Active Bid)"}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleHammer("UNSOLD")}
                    className="broadcast-btn-danger py-3.5 px-5 text-sm font-black uppercase tracking-wider"
                  >
                    <XCircle className="h-4 w-4" />
                    <span>Mark UNSOLD</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-6 rounded-2xl border border-dashed border-[#1D4ED8] bg-[#EEF2F7] p-8 text-center">
                <Sparkles className="mx-auto h-8 w-8 text-[#1D4ED8]" />
                <h3 className="mt-2 text-base font-black text-[#0F172A]">
                  Auction Block Is Clear
                </h3>
                <p className="mt-1 text-xs text-[#1D4ED8]">
                  Select any Available or Unsold player from the Player Pool
                  Directory below and click <strong>Put On Block</strong> to start
                  bidding.
                </p>
              </div>
            )}
          </div>

          {/* Live Bid History Log */}
          <div className="lg:relative lg:col-span-4">
            <div className="broadcast-card flex flex-col p-5 lg:absolute lg:inset-0">
              <div className="flex shrink-0 items-center justify-between border-b border-[#E2E8F0] pb-3">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-[#1D4ED8]" />
                  <h2 className="text-sm font-black uppercase tracking-wider text-[#0F172A]">
                    Block Bid History
                  </h2>
                </div>
                <span className="font-mono text-xs font-semibold text-[#1D4ED8]">
                  {snapshot.activeBids.length} bids
                </span>
              </div>

              <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto max-h-[480px] pr-1 lg:max-h-none">
                {snapshot.activeBids.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#64748B]">
                    No bids recorded yet for the active player.
                  </p>
                ) : (
                  snapshot.activeBids.map((bid) => {
                    const bTeam = teamMap.get(bid.team_id);
                    return (
                      <div
                        key={bid.id}
                        className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                          bid.status === "ACTIVE"
                            ? "border-[#1D4ED8]/60 bg-[#1D4ED8]/10 shadow-glow"
                            : "border-[#E2E8F0] bg-[#EEF2F7]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`font-mono text-[11px] font-bold ${
                              bid.status === "ACTIVE" ? "text-[#1D4ED8]" : "text-[#64748B]"
                            }`}
                          >
                            Bid #{bid.bid_count} · {bTeam?.short_code || "TM"}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-black uppercase ${
                              bid.status === "ACTIVE"
                                ? "bg-[#1D4ED8] text-white"
                                : "border border-[#CBD5E1] bg-white text-[#475569]"
                            }`}
                          >
                            {bid.status}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="truncate font-bold text-[#0F172A]">
                            {bTeam?.name || "Team"}
                          </span>
                          <span className="whitespace-nowrap font-mono text-sm font-black text-[#0F172A] tabular-nums">
                            {formatCurrencyINR(bid.bid_amount)}
                          </span>
                        </div>
                        <p
                          className={`mt-0.5 font-mono text-[10px] ${
                            bid.status === "ACTIVE" ? "text-[#1D4ED8]" : "text-[#64748B]"
                          }`}
                        >
                          Step: +{formatCurrencyINR(bid.increment_applied)}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 2. REGISTERED TEAMS BIDDING DIRECTORY */}
        <section className="broadcast-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D4ED8]/70 pb-4">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[#1D4ED8]" />
              <div>
                <h2 className="text-base font-black text-[#0F172A]">
                  Registered Teams &amp; Two-Phase Quota Bidding
                </h2>
                <p className="text-xs text-[#64748B]">
                  Phase 1 Mandatory XI: 5 Batters (min 1 WK) · 2 All-Rounders · 4 Bowlers. Purse reserve: ₹
                  {(snapshot.config.min_slot_reserve || 200000).toLocaleString("en-IN")}
                  /slot.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-black uppercase tracking-wider ${
                  snapshot.phaseState.phase === 2
                    ? "border-[#059669]/50 bg-[#059669]/15 text-[#059669]"
                    : "border-[#EA580C]/50 bg-[#EA580C]/15 text-[#EA580C]"
                }`}
              >
                {snapshot.phaseState.phase === 2
                  ? "Phase 2 · Extras Round Unlocked"
                  : `Phase 1 · Playing XI (${snapshot.phaseState.teamsCompletedCount}/${snapshot.phaseState.totalTeamsCount} Teams Complete)`}
              </span>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {snapshot.teams.length === 0 && (
              <div className="col-span-full rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-8 text-center text-xs text-[#64748B]">
                No teams registered yet. Create teams in the Admin panel to start bidding.
              </div>
            )}
            {snapshot.teams.map((team) => {
              const isLeading = highestActiveBid?.team_id === team.id;
              const nextBidAmount = nextBidDetails?.nextBid ?? 0;
              const exceedsPurse =
                Boolean(activePlayer) && nextBidAmount > team.maxAllowedBid;
              const isSquadFull = team.slotsLeft <= 0;
              const eligibility = team.eligibility;
              const isPhase1Locked = eligibility?.lockedForWaitGate;
              const isRoleIneligible =
                Boolean(activePlayer) && eligibility && !eligibility.eligible;
              const disabled =
                busy ||
                !activePlayer ||
                isLeading ||
                exceedsPurse ||
                isSquadFull ||
                Boolean(isRoleIneligible);

              const pursePct =
                team.purse_limit > 0
                  ? Math.round((team.purse_remaining / team.purse_limit) * 100)
                  : 0;
              const comp = team.composition;

              return (
                <div
                  key={team.id}
                  className={`broadcast-panel flex flex-col justify-between p-4 transition ${
                    isLeading
                      ? "border-[#1D4ED8] ring-2 ring-[#1D4ED8]/40 shadow-glow"
                      : isPhase1Locked
                        ? "border-[#059669]/55 bg-[#059669]/5"
                        : "hover:border-[#1D4ED8]/60"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TeamLogo
                          name={team.name}
                          shortCode={team.short_code}
                          logoUrl={team.logo_url}
                          primaryColor={team.primary_color}
                          size="md"
                        />
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-black text-[#0F172A]">
                            {team.name}
                          </h3>
                          <p className="truncate text-[11px] text-[#64748B]">
                            Principal: {team.principal_name || "Unassigned"}
                          </p>
                        </div>
                      </div>
                      {isLeading && (
                        <span className="shrink-0 rounded bg-[#1D4ED8] px-1.5 py-0.5 text-[9px] font-black uppercase text-white">
                          LEADING
                        </span>
                      )}
                    </div>

                    {isPhase1Locked && (
                      <div className="mt-2.5 rounded-lg border border-[#059669]/45 bg-[#059669]/15 px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wide text-[#059669]">
                        Playing XI Complete · Waiting for other teams
                      </div>
                    )}

                    {/* Phase 1 Playing XI Quota Progress */}
                    {comp && (
                      <div className="mt-3 grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
                        <div
                          className={`rounded-md border px-1.5 py-1 ${
                            comp.wkSlotReserved
                              ? "border-[#EA580C]/55 bg-[#EA580C]/10 text-[#EA580C]"
                              : comp.batters >= 5
                                ? "border-[#059669]/45 bg-[#059669]/10 text-[#059669]"
                                : "border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A]"
                          }`}
                          title="5 Batters required (including at least 1 Wicketkeeper)"
                        >
                          <span className="block text-[9px] uppercase text-[#64748B]">
                            BAT/WK
                          </span>
                          <strong>
                            {comp.batters}/5
                          </strong>
                          <span className="block text-[9px]">
                            WK:{comp.wicketkeepers}
                          </span>
                        </div>
                        <div
                          className={`rounded-md border px-1.5 py-1 ${
                            comp.allRounders >= 2
                              ? "border-[#059669]/45 bg-[#059669]/10 text-[#059669]"
                              : "border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A]"
                          }`}
                        >
                          <span className="block text-[9px] uppercase text-[#64748B]">
                            ALL-R
                          </span>
                          <strong>{comp.allRounders}/2</strong>
                        </div>
                        <div
                          className={`rounded-md border px-1.5 py-1 ${
                            comp.bowlers >= 4
                              ? "border-[#059669]/45 bg-[#059669]/10 text-[#059669]"
                              : "border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A]"
                          }`}
                        >
                          <span className="block text-[9px] uppercase text-[#64748B]">
                            BOWL
                          </span>
                          <strong>{comp.bowlers}/4</strong>
                        </div>
                      </div>
                    )}

                    {/* Purse & Slots Telemetry */}
                    <div className="mt-3 space-y-2 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 text-[#64748B]">
                          <Wallet className="h-3.5 w-3.5 text-[#059669]" />
                          Purse Left
                        </span>
                        <span className="font-mono font-extrabold text-[#059669] tabular-nums">
                          {formatCurrencyINR(team.purse_remaining)}
                        </span>
                      </div>

                      <div className="h-1.5 overflow-hidden rounded-full bg-[#EEF2F7]">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.min(100, Math.max(3, pursePct))}%`,
                            backgroundColor: "#059669",
                          }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#64748B]">
                          Squad:{" "}
                          <strong className="font-mono text-[#0F172A]">
                            {team.squadCount}/{team.max_squad_size}
                          </strong>
                        </span>
                        <span className="text-[#64748B]">
                          XI:{" "}
                          <strong className="font-mono text-[#1D4ED8]">
                            {Math.min(11, team.squadCount)}/11
                          </strong>
                        </span>
                      </div>

                      <div className="flex items-center justify-between border-t border-[#E2E8F0] pt-1.5 text-[10px] text-[#64748B]">
                        <span>Max Safe Bid:</span>
                        <span className="font-mono font-bold text-[#0F172A]">
                          {formatCurrencyINR(team.maxAllowedBid)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Place Bid Button */}
                  <div className="mt-3.5">
                    <button
                      type="button"
                      disabled={disabled}
                      title={
                        isRoleIneligible && eligibility?.reason
                          ? eligibility.reason
                          : undefined
                      }
                      onClick={() => handlePlaceBid(team.id)}
                      className={`min-h-[42px] w-full rounded-xl px-2 py-2.5 text-xs font-black transition ${
                        isLeading
                          ? "border border-[#EA580C] bg-[#EA580C]/15 text-[#EA580C]"
                          : isPhase1Locked
                            ? "border border-[#059669]/45 bg-[#059669]/10 text-[#059669] cursor-not-allowed"
                            : isRoleIneligible || exceedsPurse || isSquadFull
                              ? "border border-[#DC2626]/40 bg-[#DC2626]/10 text-[#DC2626] cursor-not-allowed"
                              : "bg-[#C2410C] text-white shadow-glow-orange hover:bg-[#9A3412] active:scale-[0.98] disabled:opacity-40"
                      }`}
                    >
                      {!activePlayer
                        ? "Stage a Player First"
                        : isLeading
                          ? "Highest Bidder"
                          : isPhase1Locked
                            ? "Playing XI Complete · Waiting"
                            : isRoleIneligible
                              ? eligibility?.statusBadge || "Role Quota Full"
                              : isSquadFull
                                ? "Squad Full"
                                : exceedsPurse
                                  ? "Exceeds Safe Purse"
                                  : `Place Bid · ${formatCurrencyINR(nextBidAmount)}`}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* 3. COMPLETE PLAYER POOL DIRECTORY (AVAILABLE / SOLD / UNSOLD) */}
        <section className="broadcast-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D4ED8]/70 pb-4">
            <div className="flex items-center gap-2">
              <User className="h-5 w-5 text-[#1D4ED8]" />
              <h2 className="text-base font-black text-[#0F172A]">
                Complete Player Auction Pool ({filteredPlayers.length})
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Filter Tabs */}
              <div className="flex rounded-lg border border-[#1D4ED8] bg-[#EEF2F7] p-0.5 text-[11px] font-bold">
                {(
                  [
                    { id: "ALL", label: `All (${poolCounts.all})` },
                    { id: "AVAILABLE", label: `Available (${poolCounts.available})` },
                    { id: "SOLD", label: `Sold (${poolCounts.sold})` },
                    { id: "UNSOLD", label: `Unsold (${poolCounts.unsold})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPoolFilter(tab.id)}
                    className={`rounded-md px-2.5 py-1 transition ${
                      poolFilter === tab.id
                        ? "bg-[#1D4ED8] text-white"
                        : "text-[#1D4ED8] hover:text-[#0F172A]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Search */}
              <div className="relative w-full sm:w-auto">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#64748B]" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search player or role..."
                  className="broadcast-input w-full py-1.5 pl-8 text-xs sm:w-48"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {filteredPlayers.length === 0 && (
              <div className="col-span-full rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-8 text-center text-xs text-[#64748B]">
                {snapshot.players.length === 0
                  ? "No players in the auction pool yet. Add players from the Admin panel."
                  : "No players match the current filter."}
              </div>
            )}
            {filteredPlayers.map((p) => {
              const owner = p.team_id ? teamMap.get(p.team_id) : null;
              const isOnBlock = p.auction_status === "ON_BLOCK";

              return (
                <div
                  key={p.id}
                  className={`broadcast-panel flex items-center justify-between gap-3 p-3.5 ${
                    isOnBlock
                      ? "border-[#1D4ED8] ring-1 ring-[#1D4ED8]/50 shadow-glow"
                      : ""
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <PlayerAvatar
                      name={p.name}
                      photoUrl={p.photo_url}
                      size="md"
                      accentColor={isOnBlock ? "#EA580C" : "#1D4ED8"}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-black text-[#0F172A]">
                          {p.name}
                        </p>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black uppercase ${
                            p.auction_status === "ON_BLOCK"
                              ? "bg-[#C2410C] text-white"
                              : p.auction_status === "SOLD"
                                ? "bg-[#059669]/10 text-[#059669]"
                                : p.auction_status === "UNSOLD"
                                  ? "bg-[#EA580C]/10 text-[#EA580C]"
                                  : "bg-[#1D4ED8] text-white"
                          }`}
                        >
                          {p.auction_status === "UPCOMING" || p.auction_status === "POOL"
                            ? "AVAILABLE"
                            : p.auction_status}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#334155]">
                        {p.role.replace("_", " ")} · {p.batting_style}
                        {p.age ? ` · Age ${p.age}` : ""}
                      </p>
                      {p.stats_summary && (
                        <p className="mt-0.5 line-clamp-1 text-[10px] text-[#64748B]">
                          {p.stats_summary}
                        </p>
                      )}
                      <p className="mt-0.5 font-mono text-[11px] text-[#0F172A]">
                        Base: {formatCurrencyINR(p.base_price)}
                        {p.auction_status === "SOLD" && (
                          <span className="ml-2 text-[#059669]">
                            Sold: {formatCurrencyINR(p.sold_price || p.auction_price)} (
                            {owner?.short_code})
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {(p.auction_status === "UPCOMING" || p.auction_status === "POOL") && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStagePlayer(p)}
                        className="broadcast-btn-primary py-1.5 px-2.5 text-[11px]"
                      >
                        <Play className="h-3 w-3" />
                        <span>Block</span>
                      </button>
                    )}
                    {p.auction_status === "UNSOLD" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleStagePlayer(p)}
                        className="broadcast-btn-secondary py-1.5 px-2.5 text-[11px]"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Re-Bid</span>
                      </button>
                    )}
                    {p.auction_status === "ON_BLOCK" && (
                      <span className="rounded-lg border border-[#1D4ED8] px-2 py-1 text-[10px] font-black text-[#1D4ED8]">
                        LIVE NOW
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

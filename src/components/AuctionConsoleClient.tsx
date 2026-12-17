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

        {/* Console Header with Lazy-Loaded WebP Auction Stage Banner */}
        <section className="broadcast-card relative overflow-hidden p-5 sm:p-6">
          <Image
            src="/images/auction-stage.webp"
            alt="Floodlight Arena live franchise auction stage"
            width={1200}
            height={420}
            loading="lazy"
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30"
          />
          <div className="relative z-10 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#F97316]">
                Live Franchise Auction Controller Deck · Atomic Purse Engine
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Live Auction Console
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-lg border border-[#1F2937] bg-[#090D16]/85 px-3 py-1.5 text-slate-300">
                Registered Teams:{" "}
                <strong className="font-mono text-white">{snapshot.teams.length}</strong>
              </span>
              <span className="rounded-lg border border-[#1F2937] bg-[#090D16]/85 px-3 py-1.5 text-slate-300">
                Sold:{" "}
                <strong className="font-mono text-[#10B981]">
                  {poolCounts.sold}/{poolCounts.all}
                </strong>
              </span>
              <span className="rounded-lg border border-[#1F2937] bg-[#090D16]/85 px-3 py-1.5 text-slate-300">
                Unsold Pool:{" "}
                <strong className="font-mono text-[#EF4444]">{poolCounts.unsold}</strong>
              </span>

              {auctionCompleted ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleAuctionStatus("REOPEN")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#10B981]/60 bg-[#10B981]/15 px-3 py-1.5 text-xs font-bold text-[#10B981] transition hover:bg-[#10B981]/25 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Auction Completed · Reopen</span>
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F97316]/60 bg-[#F97316]/15 px-3 py-1.5 text-xs font-bold text-[#F97316] transition hover:bg-[#F97316]/25 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>End Auction</span>
                </button>
              )}
            </div>
          </div>
          {auctionCompleted && (
            <div className="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-3.5 py-2 text-xs text-emerald-200">
              <span className="inline-flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-[#10B981]" />
                Auction is over. All franchises can now download their official acquired player list (CSV &amp; PDF) in the Team Portal.
              </span>
            </div>
          )}
        </section>

        {/* Live Feedback Banner */}
        {banner && (
          <div
            className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-bold shadow-lg ${
              banner.type === "sold"
                ? "border-[#28C5E5] bg-gradient-to-r from-[#2457A7] via-[#28C5E5]/30 to-[#102A56] text-white shadow-glow"
                : banner.type === "unsold"
                  ? "border-amber-400/60 bg-amber-500/20 text-amber-100"
                  : banner.type === "err"
                    ? "border-red-400/60 bg-red-500/20 text-red-100"
                    : "border-[#28C5E5]/60 bg-[#2457A7]/70 text-white"
            }`}
          >
            {banner.type === "err" ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-300" />
            ) : banner.type === "sold" ? (
              <Gavel className="h-4 w-4 shrink-0 text-[#28C5E5]" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#28C5E5]" />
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

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] pb-3.5">
              <div className="flex items-center gap-2">
                <Gavel className="h-5 w-5 text-[#F97316]" />
                <h2 className="font-display text-base font-bold text-white">
                  Active Auction Stage
                </h2>
              </div>

              {activePlayer && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md border border-[#F97316]/70 bg-[#F97316]/15 px-3 py-0.5 font-mono text-[11px] font-black text-[#F97316]">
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
                <div className="flex flex-col justify-between gap-5 rounded-2xl border border-[#F97316]/45 bg-gradient-to-br from-[#F97316]/12 via-[#111827] to-[#090D16] p-5 sm:flex-row sm:items-center">
                  <div className="flex items-start gap-4">
                    <PlayerAvatar
                      name={activePlayer.name}
                      photoUrl={activePlayer.photo_url}
                      size="xl"
                      accentColor="#F97316"
                      className="border-2 shadow-glow-orange"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-[#2563EB] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                          {activePlayer.role.replace("_", " ")}
                        </span>
                        <span className="text-xs font-semibold text-slate-300">
                          {activePlayer.nationality}
                          {activePlayer.age ? ` · Age ${activePlayer.age}` : ""}
                          {activePlayer.jersey_number !== null
                            ? ` · #${activePlayer.jersey_number}`
                            : ""}
                        </span>
                      </div>
                      <h3 className="mt-1.5 font-display text-2xl font-bold text-white sm:text-3xl">
                        {activePlayer.name}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {activePlayer.batting_style} · {activePlayer.bowling_style}
                      </p>
                      {activePlayer.stats_summary && (
                        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-300">
                          {activePlayer.stats_summary}
                        </p>
                      )}
                      <p className="mt-2 text-xs text-slate-300">
                        Base Price:{" "}
                        <strong className="font-mono text-white">
                          {formatCurrencyINR(activePlayer.base_price)}
                        </strong>{" "}
                        · Career:{" "}
                        <strong className="font-mono text-[#10B981]">
                          {activePlayer.runs_scored}R / {activePlayer.wickets_taken}W
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#F97316]/60 bg-[#090D16] px-5 py-3.5 text-left shadow-glow-orange sm:text-right">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-[#F97316]">
                      {highestActiveBid ? "Current Highest Bid" : "Opening Base Price"}
                    </p>
                    <p className="mt-1 font-mono text-3xl font-extrabold text-white tabular-nums sm:text-4xl">
                      {formatCurrencyINR(
                        highestActiveBid
                          ? highestActiveBid.bid_amount
                          : activePlayer.base_price
                      )}
                    </p>
                    <p className="mt-1 text-xs font-bold text-[#F97316]">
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
                      <TrendingUp className="h-4 w-4 text-[#F97316]" />
                      <span className="text-xs font-black uppercase tracking-wider text-white">
                        Price-Band Bid Increment Engine
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md border border-[#F97316]/60 bg-[#F97316]/15 px-2.5 py-1 font-mono text-[11px] font-bold text-[#F97316]">
                        Current Slab: {nextBidDetails.slabRange}
                      </span>
                      <span className="rounded-md border border-[#2563EB]/60 bg-[#2563EB]/20 px-2.5 py-1 font-mono text-[11px] font-bold text-white tabular-nums">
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
                            ? "border-[#F97316] bg-[#F97316]/15 shadow-glow-orange"
                            : "border-[#1F2937] bg-[#090D16] opacity-75"
                        }`}
                      >
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
                          {s.range}
                        </p>
                        <p
                          className={`mt-0.5 font-mono text-xs font-black tabular-nums ${
                            s.active ? "text-[#F97316]" : "text-white"
                          }`}
                        >
                          {s.step}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Controller Slab Toggles & Optional Custom Override */}
                  <div className="grid grid-cols-1 gap-3 border-t border-[#1F2937] pt-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Opening Bid Mode
                      </span>
                      <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#1F2937] bg-[#090D16] p-0.5 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setOpeningRaise(false)}
                          className={`rounded-md py-1 transition ${
                            !openingRaise
                              ? "bg-[#2563EB] text-white"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          Base Price
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpeningRaise(true)}
                          className={`rounded-md py-1 transition ${
                            openingRaise
                              ? "bg-[#2563EB] text-white"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          +₹50K
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Up to ₹10L Step
                      </span>
                      <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#1F2937] bg-[#090D16] p-0.5 font-mono text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setLowBandStep(50_000)}
                          className={`rounded-md py-1 transition ${
                            lowBandStep === 50_000
                              ? "bg-[#2563EB] text-white"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          +₹50K
                        </button>
                        <button
                          type="button"
                          onClick={() => setLowBandStep(25_000)}
                          className={`rounded-md py-1 transition ${
                            lowBandStep === 25_000
                              ? "bg-[#2563EB] text-white"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          +₹25K
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Above ₹50L Step
                      </span>
                      <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#1F2937] bg-[#090D16] p-0.5 font-mono text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setHighBandStep(250_000)}
                          className={`rounded-md py-1 transition ${
                            highBandStep === 250_000
                              ? "bg-[#2563EB] text-white"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          +₹2.5L
                        </button>
                        <button
                          type="button"
                          onClick={() => setHighBandStep(500_000)}
                          className={`rounded-md py-1 transition ${
                            highBandStep === 500_000
                              ? "bg-[#2563EB] text-white"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          +₹5L
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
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
                            className="shrink-0 text-[11px] font-bold text-[#F97316] hover:text-white"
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
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#10B981] px-4 py-3.5 text-sm font-black uppercase tracking-wider text-slate-950 shadow-glow-emerald transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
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
              <div className="mt-6 rounded-2xl border border-dashed border-[#2457A7] bg-[#0A1D3E]/60 p-8 text-center">
                <Sparkles className="mx-auto h-8 w-8 text-[#28C5E5]" />
                <h3 className="mt-2 text-base font-black text-white">
                  Auction Block is Clear
                </h3>
                <p className="mt-1 text-xs text-blue-200/80">
                  Select any Available or Unsold player from the Player Pool
                  Directory below and click <strong>Put On Block</strong> to start
                  bidding.
                </p>
              </div>
            )}
          </div>

          {/* Live Bid History Log */}
          <div className="broadcast-card flex flex-col p-5 lg:col-span-4">
            <div className="flex items-center justify-between border-b border-[#2457A7]/70 pb-3">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[#28C5E5]" />
                <h2 className="text-sm font-black uppercase tracking-wider text-white">
                  Block Bid History
                </h2>
              </div>
              <span className="font-mono text-xs text-[#28C5E5]">
                {snapshot.activeBids.length} bids
              </span>
            </div>

            <div className="mt-3 flex-1 space-y-2 overflow-y-auto max-h-[390px] pr-1">
              {snapshot.activeBids.length === 0 ? (
                <p className="py-6 text-center text-xs text-blue-200/70">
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
                          ? "border-[#28C5E5] bg-[#2457A7]/60 shadow-glow"
                          : "border-[#2457A7]/50 bg-[#0A1D3E]/80 opacity-80"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11px] font-bold text-[#28C5E5]">
                          Bid #{bid.bid_count} · {bTeam?.short_code || "TM"}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-black uppercase ${
                            bid.status === "ACTIVE"
                              ? "bg-[#28C5E5] text-[#102A56]"
                              : "bg-[#102A56] text-blue-200"
                          }`}
                        >
                          {bid.status}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between">
                        <span className="font-bold text-white">
                          {bTeam?.name || "Team"}
                        </span>
                        <span className="font-mono text-sm font-black text-white tabular-nums">
                          {formatCurrencyINR(bid.bid_amount)}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[10px] text-blue-200/75">
                        Step: +{formatCurrencyINR(bid.increment_applied)}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>

        {/* 2. REGISTERED TEAMS BIDDING DIRECTORY */}
        <section className="broadcast-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2457A7]/70 pb-4">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[#28C5E5]" />
              <div>
                <h2 className="text-base font-black text-white">
                  Registered Teams &amp; One-Click Tiered Bidding
                </h2>
                <p className="text-xs text-blue-200/75">
                  Purse validation automatically protects mandatory slot reserves (₹
                  {(snapshot.config.min_slot_reserve || 200000).toLocaleString("en-IN")}
                  /slot for Playing XI)
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {snapshot.teams.length === 0 && (
              <div className="col-span-full rounded-xl border border-dashed border-[#1F2937] bg-[#090D16] p-8 text-center text-xs text-slate-400">
                No teams registered yet. Create teams in the Admin panel to start bidding.
              </div>
            )}
            {snapshot.teams.map((team) => {
              const isLeading = highestActiveBid?.team_id === team.id;
              const nextBidAmount = nextBidDetails?.nextBid ?? 0;
              const exceedsPurse =
                Boolean(activePlayer) && nextBidAmount > team.maxAllowedBid;
              const isSquadFull = team.slotsLeft <= 0;
              const disabled =
                busy || !activePlayer || isLeading || exceedsPurse || isSquadFull;

              const pursePct =
                team.purse_limit > 0
                  ? Math.round((team.purse_remaining / team.purse_limit) * 100)
                  : 0;

              return (
                <div
                  key={team.id}
                  className={`broadcast-panel flex flex-col justify-between p-4 transition ${
                    isLeading
                      ? "border-[#28C5E5] ring-2 ring-[#28C5E5]/40 shadow-glow"
                      : "hover:border-[#28C5E5]/60"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <TeamLogo
                          name={team.name}
                          shortCode={team.short_code}
                          logoUrl={team.logo_url}
                          primaryColor={team.primary_color}
                          size="md"
                        />
                        <div>
                          <h3 className="text-sm font-black text-white">
                            {team.name}
                          </h3>
                          <p className="text-[11px] text-blue-200/75">
                            Principal: {team.principal_name || "Unassigned"}
                          </p>
                        </div>
                      </div>
                      {isLeading && (
                        <span className="rounded bg-[#28C5E5] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#102A56]">
                          LEADING
                        </span>
                      )}
                    </div>

                    {/* Purse & Slots Telemetry */}
                    <div className="mt-3.5 space-y-2 rounded-xl border border-[#1F2937] bg-[#090D16] p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <Wallet className="h-3.5 w-3.5 text-[#10B981]" />
                          Purse Left
                        </span>
                        <span className="font-mono font-extrabold text-[#10B981] tabular-nums">
                          {formatCurrencyINR(team.purse_remaining)}
                        </span>
                      </div>

                      <div className="h-1.5 overflow-hidden rounded-full bg-[#1F2937]">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.min(100, Math.max(3, pursePct))}%`,
                            backgroundColor: "#10B981",
                          }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-blue-200/75">
                          Squad:{" "}
                          <strong className="font-mono text-white">
                            {team.squadCount}/{team.max_squad_size}
                          </strong>
                        </span>
                        <span className="text-blue-200/75">
                          Slots Left:{" "}
                          <strong className="font-mono text-[#28C5E5]">
                            {team.slotsLeft}
                          </strong>
                        </span>
                      </div>

                      <div className="flex items-center justify-between border-t border-[#2457A7]/40 pt-1.5 text-[10px] text-blue-200/75">
                        <span>Max Safe Bid:</span>
                        <span className="font-mono font-bold text-white">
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
                      onClick={() => handlePlaceBid(team.id)}
                      className={`w-full rounded-xl py-2.5 text-xs font-black transition ${
                        isLeading
                          ? "border border-[#F97316] bg-[#F97316]/15 text-[#F97316]"
                          : exceedsPurse || isSquadFull
                            ? "border border-[#EF4444]/40 bg-[#EF4444]/10 text-red-300/75 cursor-not-allowed"
                            : "bg-[#F97316] text-slate-950 shadow-glow-orange hover:bg-orange-400 active:scale-[0.98] disabled:opacity-40"
                      }`}
                    >
                      {!activePlayer
                        ? "Stage a Player First"
                        : isLeading
                          ? "Highest Bidder"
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2457A7]/70 pb-4">
            <div className="flex items-center gap-2">
              <User className="h-5 w-5 text-[#28C5E5]" />
              <h2 className="text-base font-black text-white">
                Complete Player Auction Pool ({filteredPlayers.length})
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Filter Tabs */}
              <div className="flex rounded-lg border border-[#2457A7] bg-[#0A1D3E] p-0.5 text-[11px] font-bold">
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
                        ? "bg-[#28C5E5] text-[#102A56]"
                        : "text-blue-100/80 hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Search */}
              <div className="relative w-full sm:w-auto">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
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
              <div className="col-span-full rounded-xl border border-dashed border-[#1F2937] bg-[#090D16] p-8 text-center text-xs text-slate-400">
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
                      ? "border-[#28C5E5] ring-1 ring-[#28C5E5]/50 shadow-glow"
                      : ""
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <PlayerAvatar
                      name={p.name}
                      photoUrl={p.photo_url}
                      size="md"
                      accentColor={isOnBlock ? "#F97316" : "#2563EB"}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-sm font-black text-white">
                          {p.name}
                        </p>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black uppercase ${
                            p.auction_status === "ON_BLOCK"
                              ? "bg-[#F97316] text-slate-950"
                              : p.auction_status === "SOLD"
                                ? "bg-emerald-500/25 text-emerald-200"
                                : p.auction_status === "UNSOLD"
                                  ? "bg-amber-500/25 text-amber-200"
                                  : "bg-[#2563EB] text-white"
                          }`}
                        >
                          {p.auction_status === "UPCOMING" || p.auction_status === "POOL"
                            ? "AVAILABLE"
                            : p.auction_status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300">
                        {p.role.replace("_", " ")} · {p.batting_style}
                        {p.age ? ` · Age ${p.age}` : ""}
                      </p>
                      {p.stats_summary && (
                        <p className="mt-0.5 line-clamp-1 text-[10px] text-slate-400">
                          {p.stats_summary}
                        </p>
                      )}
                      <p className="mt-0.5 font-mono text-[11px] text-slate-200">
                        Base: {formatCurrencyINR(p.base_price)}
                        {p.auction_status === "SOLD" && (
                          <span className="ml-2 text-[#10B981]">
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
                      <span className="rounded-lg border border-[#28C5E5] px-2 py-1 text-[10px] font-black text-[#28C5E5]">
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

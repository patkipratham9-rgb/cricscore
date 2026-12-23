"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  Gavel,
  Radio,
  Search,
  Sparkles,
  Trophy,
  User,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Footer } from "@/components/Footer";
import {
  AnimatedMetricValue,
  MotionTabPill,
  StaggerContainer,
  StaggerItem,
} from "@/components/MotionPrimitives";
import { Navbar } from "@/components/Navbar";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { apiFetch, OP_AUCTION_VIEWER } from "@/lib/client-api";
import { formatCurrencyINR } from "@/lib/scoring";
import type { AuctionConsoleSnapshot } from "@/lib/store";
import type {
  AuctionPlayerStatus,
  PlayerRegistrationStatus,
  PlayerRole,
  SessionPayload,
} from "@/types";

export interface UserRegistrationBadge {
  id: string;
  reference_id: string;
  name: string;
  photo_url: string;
  role: PlayerRole;
  jersey_number: number | null;
  registration_status: PlayerRegistrationStatus;
  auction_status: AuctionPlayerStatus;
  base_price: number;
  sold_price: number;
  team: {
    id: string;
    name: string;
    short_code: string;
    logo_url?: string;
    primary_color: string;
  } | null;
}

interface UserAuctionViewClientProps {
  session: SessionPayload | null;
  initialSnapshot: AuctionConsoleSnapshot;
  initialMyRegistrations: UserRegistrationBadge[];
}

export function UserAuctionViewClient({
  session,
  initialSnapshot,
  initialMyRegistrations,
}: UserAuctionViewClientProps) {
  const [snapshot, setSnapshot] = useState<AuctionConsoleSnapshot>(initialSnapshot);
  const [myRegistrations, setMyRegistrations] = useState<UserRegistrationBadge[]>(
    initialMyRegistrations
  );
  const [poolFilter, setPoolFilter] = useState<"ALL" | "AVAILABLE" | "SOLD" | "UNSOLD">("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const refreshViewer = useCallback(async () => {
    try {
      const res = await apiFetch(OP_AUCTION_VIEWER, { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as {
          snapshot: AuctionConsoleSnapshot;
          myRegistrations: UserRegistrationBadge[];
        };
        if (next.snapshot) setSnapshot(next.snapshot);
        if (next.myRegistrations) setMyRegistrations(next.myRegistrations);
      }
    } catch {
      // ignore
    }
  }, []);

  const realtimeStatus = useRealtimeSync(refreshViewer);

  const teamMap = useMemo(
    () => new Map(snapshot.teams.map((t) => [t.id, t])),
    [snapshot.teams]
  );

  const activePlayer = snapshot.activePlayer;
  const highestActiveBid = snapshot.highestActiveBid;
  const leadingTeam = highestActiveBid
    ? teamMap.get(highestActiveBid.team_id)
    : null;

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
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.role.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [snapshot.players, poolFilter, searchQuery]);

  const counts = useMemo(() => {
    let available = 0;
    let sold = 0;
    let unsold = 0;
    for (const p of snapshot.players) {
      if (p.auction_status === "SOLD") sold += 1;
      else if (p.auction_status === "UNSOLD") unsold += 1;
      else available += 1;
    }
    return { all: snapshot.players.length, available, sold, unsold };
  }, [snapshot.players]);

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
            { label: "Live Auction Room" },
          ]}
        />

        {/* Header + Phase Status */}
        <section className="broadcast-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#EA580C]/40 bg-[#EA580C]/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#EA580C]">
                  <Radio className="h-3 w-3 animate-pulse" />
                  Spectator &amp; Registered Player View
                </span>
                <span
                  className={`rounded-md border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${
                    snapshot.phaseState.phase === 2
                      ? "border-[#059669]/40 bg-[#059669]/10 text-[#059669]"
                      : "border-[#1D4ED8]/40 bg-[#1D4ED8]/10 text-[#1D4ED8]"
                  }`}
                >
                  {snapshot.phaseState.phase === 2
                    ? "Phase 2 · Extras Round Unlocked"
                    : `Phase 1 · Mandatory XI (${snapshot.phaseState.teamsCompletedCount}/${snapshot.phaseState.totalTeamsCount} Teams Ready)`}
                </span>
              </div>
              <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
                Live Player Auction Room
              </h1>
              <p className="mt-1 text-xs text-[#64748B]">
                Follow real-time player lots, live franchise purses, Playing XI role quotas, and your personal registration status.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {session ? (
                <Link
                  href="/account"
                  className="broadcast-btn-secondary text-xs"
                >
                  <User className="h-3.5 w-3.5 text-[#1D4ED8]" />
                  <span>My Reference ID</span>
                </Link>
              ) : (
                <Link
                  href="/login?next=/auction/live"
                  className="broadcast-btn-secondary text-xs"
                >
                  <span>Sign In to Track Your Lot</span>
                </Link>
              )}
              <Link
                href="/register-player"
                className="broadcast-btn-primary text-xs"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Register as Player</span>
              </Link>
            </div>
          </div>
        </section>

        {/* Personal Registered Player Status Tracker */}
        {myRegistrations.length > 0 && (
          <section className="broadcast-card border-[#1D4ED8]/40 p-5">
            <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
              <div className="flex items-center gap-2">
                <Trophy className="h-4 w-4 text-[#1D4ED8]" />
                <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#0F172A]">
                  Your Registered Player Auction Status
                </h2>
              </div>
              <Link
                href="/account"
                className="text-xs font-semibold text-[#1D4ED8] hover:underline"
              >
                View in User Panel
              </Link>
            </div>

            <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-2">
              {myRegistrations.map((reg) => (
                <div
                  key={reg.id}
                  className="broadcast-panel flex flex-wrap items-center justify-between gap-3 p-3.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <PlayerAvatar
                      name={reg.name}
                      photoUrl={reg.photo_url}
                      size="md"
                      accentColor={reg.team?.primary_color || "#1D4ED8"}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate font-display text-sm font-bold text-[#0F172A]">
                          {reg.name}
                        </p>
                        <span className="rounded border border-[#E2E8F0] bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1D4ED8]">
                          {reg.reference_id}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#64748B]">
                        {reg.role.replace("_", " ")} · Reg:{" "}
                        <strong className="text-[#0F172A]">
                          {reg.registration_status}
                        </strong>
                        {reg.base_price > 0
                          ? ` · Base ${formatCurrencyINR(reg.base_price)}`
                          : ""}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    {reg.auction_status === "SOLD" ? (
                      <div className="space-y-0.5">
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#059669]/40 bg-[#059669]/15 px-2.5 py-0.5 text-[10px] font-black uppercase text-[#059669]">
                          <CheckCircle2 className="h-3 w-3" />
                          SOLD · {formatCurrencyINR(reg.sold_price)}
                        </span>
                        {reg.team && (
                          <p className="text-[11px] font-bold text-[#0F172A]">
                            {reg.team.name}
                          </p>
                        )}
                      </div>
                    ) : reg.auction_status === "ON_BLOCK" ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#EA580C]/50 bg-[#EA580C]/15 px-2.5 py-1 text-[10px] font-black uppercase text-[#EA580C]">
                        <Sparkles className="h-3 w-3 animate-pulse" />
                        LIVE ON BLOCK
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[10px] font-bold uppercase text-[#64748B]">
                        <Clock className="h-3 w-3" />
                        {reg.auction_status}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Active Spotlight + Live Bid Ticker */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="broadcast-card p-5 sm:p-6 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3.5">
              <div className="flex items-center gap-2">
                <Gavel className="h-5 w-5 text-[#EA580C]" />
                <h2 className="font-display text-base font-bold text-[#0F172A]">
                  Active Auction Lot
                </h2>
              </div>
              <span className="rounded-md border border-[#EA580C]/45 bg-[#EA580C]/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#EA580C]">
                {activePlayer ? `BIDS: #${snapshot.activeBidCount}` : "STANDBY"}
              </span>
            </div>

            {activePlayer ? (
              <div className="mt-5 flex flex-col justify-between gap-5 rounded-2xl border border-[#EA580C]/45 bg-gradient-to-br from-[#EA580C]/10 via-[#FFFFFF] to-[#FFFFFF] p-5 sm:flex-row sm:items-center">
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
                      <span className="rounded bg-[#1D4ED8] px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                        {activePlayer.role.replace("_", " ")}
                      </span>
                      <span className="text-xs font-semibold text-[#64748B]">
                        {activePlayer.nationality}
                        {activePlayer.age ? ` · Age ${activePlayer.age}` : ""}
                      </span>
                    </div>
                    <h3 className="mt-1.5 font-display text-2xl font-bold text-[#0F172A]">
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
                      </strong>
                    </p>
                  </div>
                </div>

                <div className="shrink-0 rounded-xl border border-[#EA580C]/50 bg-[#EEF2F7] px-5 py-3.5 text-left sm:text-right">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-[#EA580C]">
                    {highestActiveBid ? "Current Highest Bid" : "Opening Base Price"}
                  </p>
                  <p className="mt-1 font-mono text-3xl font-extrabold text-[#0F172A] tabular-nums">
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
            ) : (
              <div className="mt-6 rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-10 text-center">
                <Gavel className="mx-auto h-8 w-8 text-[#64748B]" />
                <p className="mt-2 font-display text-sm font-bold text-[#0F172A]">
                  Waiting for the Auction Controller to stage the next player
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  This page updates automatically in real time when bidding opens.
                </p>
              </div>
            )}
          </div>

          {/* Live Bid History */}
          <div className="broadcast-card p-5 lg:col-span-4">
            <h2 className="border-b border-[#E2E8F0] pb-3 font-display text-sm font-bold uppercase tracking-wider text-[#0F172A]">
              Live Bid Feed ({snapshot.activeBids.length})
            </h2>
            <div className="mt-3 max-h-[300px] space-y-2 overflow-y-auto pr-1">
              {snapshot.activeBids.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#64748B]">
                  No bids recorded on the current lot yet.
                </p>
              ) : (
                snapshot.activeBids.map((bid) => {
                  const bTeam = teamMap.get(bid.team_id);
                  return (
                    <div
                      key={bid.id}
                      className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                        bid.status === "ACTIVE"
                          ? "border-[#1D4ED8]/60 bg-[#1D4ED8]/10"
                          : "border-[#E2E8F0] bg-[#EEF2F7]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-bold text-[#1D4ED8]">
                          Bid #{bid.bid_count} · {bTeam?.short_code || "TM"}
                        </span>
                        <span className="font-mono font-black text-[#0F172A] tabular-nums">
                          {formatCurrencyINR(bid.bid_amount)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate font-semibold text-[#334155]">
                        {bTeam?.name || "Franchise"}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>

        {/* Franchise Purse & Two-Phase Playing XI Quota Board */}
        <section className="broadcast-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-4">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[#1D4ED8]" />
              <div>
                <h2 className="font-display text-base font-bold text-[#0F172A]">
                  Franchise Purses &amp; Playing XI Quotas
                </h2>
                <p className="text-xs text-[#64748B]">
                  Phase 1 requires 5 Batters (min 1 WK), 2 All-Rounders, and 4 Specialist Bowlers per team before Phase 2 Extras unlock.
                </p>
              </div>
            </div>
          </div>

          <StaggerContainer className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {snapshot.teams.map((team) => {
              const comp = team.composition;
              const isLocked = team.eligibility?.lockedForWaitGate;
              return (
                <StaggerItem
                  key={team.id}
                  className={`broadcast-panel space-y-3 p-4 ${
                    isLocked ? "border-[#059669]/55" : ""
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <TeamLogo
                      name={team.name}
                      shortCode={team.short_code}
                      logoUrl={team.logo_url}
                      primaryColor={team.primary_color}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-[#0F172A]">
                        {team.name}
                      </h3>
                      <p className="font-mono text-xs font-bold text-[#059669] tabular-nums">
                        <Wallet className="mr-1 inline h-3 w-3" />
                        {formatCurrencyINR(team.purse_remaining)}
                      </p>
                    </div>
                  </div>

                  {isLocked && (
                    <div className="rounded-md border border-[#059669]/40 bg-[#059669]/10 px-2 py-1 text-[10px] font-bold uppercase text-[#059669]">
                      Playing XI Complete · Waiting for other teams
                    </div>
                  )}

                  {comp && (
                    <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
                      <div className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] py-1">
                        <span className="block text-[9px] text-[#64748B]">BAT/WK</span>
                        <strong className="text-[#0F172A]">
                          {comp.batters}/5 (WK:{comp.wicketkeepers})
                        </strong>
                      </div>
                      <div className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] py-1">
                        <span className="block text-[9px] text-[#64748B]">ALL-R</span>
                        <strong className="text-[#0F172A]">{comp.allRounders}/2</strong>
                      </div>
                      <div className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] py-1">
                        <span className="block text-[9px] text-[#64748B]">BOWL</span>
                        <strong className="text-[#0F172A]">{comp.bowlers}/4</strong>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                    <span>
                      Playing XI:{" "}
                      <strong className="font-mono text-[#1D4ED8]">
                        {Math.min(11, team.squadCount)}/11
                      </strong>
                    </span>
                    <span>
                      Total:{" "}
                      <strong className="font-mono text-[#0F172A]">
                        {team.squadCount}/{team.max_squad_size}
                      </strong>
                    </span>
                  </div>
                </StaggerItem>
              );
            })}
          </StaggerContainer>
        </section>

        {/* Auction Player Pool Directory */}
        <section className="broadcast-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
            <h2 className="font-display text-base font-bold text-[#0F172A]">
              Approved Auction Pool ({filteredPlayers.length})
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-0.5 text-[11px] font-bold">
                {(
                  [
                    { id: "ALL", label: `All (${counts.all})` },
                    { id: "AVAILABLE", label: `Pool (${counts.available})` },
                    { id: "SOLD", label: `Sold (${counts.sold})` },
                    { id: "UNSOLD", label: `Unsold (${counts.unsold})` },
                  ] as const
                ).map((tab) => {
                  const active = poolFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setPoolFilter(tab.id)}
                      className={`relative rounded-md px-2.5 py-1 transition ${
                        active ? "text-white" : "text-[#64748B] hover:text-[#0F172A]"
                      }`}
                    >
                      {active && (
                        <MotionTabPill
                          layoutId="user-auction-pool-tab"
                          className="absolute inset-0 rounded-md bg-[#1D4ED8]"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search player..."
                  className="broadcast-input py-1.5 pl-8 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredPlayers.map((p) => {
              const owner = p.team_id ? teamMap.get(p.team_id) : null;
              return (
                <div
                  key={p.id}
                  className="broadcast-panel flex items-center justify-between gap-3 p-3.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <PlayerAvatar
                      name={p.name}
                      photoUrl={p.photo_url}
                      size="md"
                      accentColor={owner?.primary_color || "#1D4ED8"}
                    />
                    <div className="min-w-0">
                      <p className="truncate font-display text-sm font-bold text-[#0F172A]">
                        {p.name}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        {p.role.replace("_", " ")} · Base{" "}
                        {formatCurrencyINR(p.base_price)}
                      </p>
                      {owner && (
                        <p className="mt-0.5 truncate text-[11px] font-bold text-[#1D4ED8]">
                          {owner.name}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-black uppercase ${
                        p.auction_status === "SOLD"
                          ? "border-[#059669]/40 bg-[#059669]/15 text-[#059669]"
                          : p.auction_status === "ON_BLOCK"
                            ? "border-[#EA580C]/50 bg-[#EA580C]/15 text-[#EA580C]"
                            : p.auction_status === "UNSOLD"
                              ? "border-[#DC2626]/40 bg-[#DC2626]/10 text-[#DC2626]"
                              : "border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B]"
                      }`}
                    >
                      {p.auction_status === "SOLD"
                        ? formatCurrencyINR(p.sold_price || p.auction_price || 0)
                        : p.auction_status}
                    </span>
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

"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight, Coins, RotateCcw, Trophy } from "lucide-react";
import { TeamLogo } from "@/components/TeamLogo";
import type { TeamRecord } from "@/types";

interface TossCoinWidgetProps {
  teamA?: TeamRecord | null;
  teamB?: TeamRecord | null;
  onResult: (winnerTeamId: string, face: "HEADS" | "TAILS") => void;
}

function getFairCoinFace(): "HEADS" | "TAILS" {
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    window.crypto.getRandomValues(arr);
    return arr[0] % 2 === 0 ? "HEADS" : "TAILS";
  }
  return Math.random() < 0.5 ? "HEADS" : "TAILS";
}

export function TossCoinWidget({
  teamA,
  teamB,
  onResult,
}: TossCoinWidgetProps) {
  const [swapped, setSwapped] = useState(false);
  const [flipping, setFlipping] = useState(false);
  const [flipKey, setFlipKey] = useState(0);
  const [targetFace, setTargetFace] = useState<"HEADS" | "TAILS" | null>(null);
  const [settledFace, setSettledFace] = useState<"HEADS" | "TAILS" | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const headsTeam = swapped ? teamB : teamA;
  const tailsTeam = swapped ? teamA : teamB;

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  function handleFlip() {
    if (flipping) return;
    if (timerRef.current) clearTimeout(timerRef.current);

    const outcome = getFairCoinFace();
    setFlipping(true);
    setSettledFace(null);
    setTargetFace(outcome);
    setFlipKey((k) => k + 1);

    timerRef.current = setTimeout(() => {
      setFlipping(false);
      setSettledFace(outcome);
      const winner = outcome === "HEADS" ? headsTeam : tailsTeam;
      if (winner) {
        onResult(winner.id, outcome);
      }
    }, 1520);
  }

  const winningTeam =
    settledFace === "HEADS"
      ? headsTeam
      : settledFace === "TAILS"
        ? tailsTeam
        : null;

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
        <div className="flex items-center gap-2">
          <Coins className="h-4 w-4 text-[#EA580C]" />
          <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[#0F172A]">
            Official Match Toss Coin
          </h3>
        </div>
        <button
          type="button"
          disabled={flipping}
          onClick={() => {
            setSwapped((s) => !s);
            setSettledFace(null);
          }}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#334155] transition hover:border-[#1D4ED8] hover:text-[#0F172A] disabled:opacity-50"
        >
          <ArrowLeftRight className="h-3 w-3" />
          <span>Swap Heads / Tails</span>
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 items-center gap-5 md:grid-cols-12">
        {/* Team Side Mapping */}
        <div className="space-y-2.5 md:col-span-4">
          <div
            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
              settledFace === "HEADS"
                ? "border-[#EA580C] bg-[#EA580C]/15"
                : "border-[#E2E8F0] bg-[#FFFFFF]"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {headsTeam && (
                <TeamLogo
                  name={headsTeam.name}
                  shortCode={headsTeam.short_code}
                  logoUrl={headsTeam.logo_url}
                  primaryColor={headsTeam.primary_color}
                  size="sm"
                />
              )}
              <span className="truncate text-xs font-bold text-[#0F172A]">
                {headsTeam?.name || "Team A"}
              </span>
            </div>
            <span className="shrink-0 rounded bg-[#C2410C] px-2 py-0.5 font-mono text-[10px] font-black text-white">
              HEADS
            </span>
          </div>

          <div
            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
              settledFace === "TAILS"
                ? "border-[#1D4ED8] bg-[#1D4ED8]/20"
                : "border-[#E2E8F0] bg-[#FFFFFF]"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {tailsTeam && (
                <TeamLogo
                  name={tailsTeam.name}
                  shortCode={tailsTeam.short_code}
                  logoUrl={tailsTeam.logo_url}
                  primaryColor={tailsTeam.primary_color}
                  size="sm"
                />
              )}
              <span className="truncate text-xs font-bold text-[#0F172A]">
                {tailsTeam?.name || "Team B"}
              </span>
            </div>
            <span className="shrink-0 rounded bg-[#1D4ED8] px-2 py-0.5 font-mono text-[10px] font-black text-white">
              TAILS
            </span>
          </div>
        </div>

        {/* 3D Spinning Match Coin */}
        <div className="flex flex-col items-center justify-center md:col-span-4">
          <div className="coin-stage flex h-28 w-28 items-center justify-center">
            <div
              key={flipKey}
              className={`coin-3d h-24 w-24 ${
                targetFace === "HEADS"
                  ? "animate-coin-heads"
                  : targetFace === "TAILS"
                    ? "animate-coin-tails"
                    : ""
              }`}
            >
              {/* HEADS Face (Gold / Cosmic Orange Metallic) */}
              <div
                className="coin-face flex flex-col items-center justify-center rounded-full border-4 border-amber-300 shadow-lg shadow-amber-500/25"
                style={{
                  background:
                    "radial-gradient(circle at 30% 25%, #FDE68A 0%, #F59E0B 52%, #B45309 100%)",
                }}
              >
                <span className="font-mono text-[9px] font-black uppercase tracking-widest text-amber-950/85">
                  HEADS
                </span>
                <span className="font-display text-xl font-black tracking-tight text-slate-950">
                  {headsTeam?.short_code || "H"}
                </span>
                <span className="font-mono text-[8px] font-bold uppercase tracking-widest text-amber-950/75">
                  CRICSCORE
                </span>
              </div>

              {/* TAILS Face (Electric Blue / Steel Metallic) */}
              <div
                className="coin-face coin-face-back flex flex-col items-center justify-center rounded-full border-4 border-sky-300 shadow-lg shadow-blue-500/30"
                style={{
                  background:
                    "radial-gradient(circle at 30% 25%, #93C5FD 0%, #2563EB 52%, #1E3A8A 100%)",
                }}
              >
                <span className="font-mono text-[9px] font-black uppercase tracking-widest text-[#1D4ED8]">
                  TAILS
                </span>
                <span className="font-display text-xl font-black tracking-tight text-[#0F172A]">
                  {tailsTeam?.short_code || "T"}
                </span>
                <span className="font-mono text-[8px] font-bold uppercase tracking-widest text-[#1D4ED8]">
                  CRICSCORE
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Flip Trigger & Result Readout */}
        <div className="flex flex-col items-stretch justify-center gap-2.5 md:col-span-4">
          <button
            type="button"
            disabled={flipping}
            onClick={handleFlip}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#C2410C] px-4 py-3 text-xs font-black uppercase tracking-wider text-white shadow-glow-orange transition hover:bg-[#9A3412] active:scale-[0.98] disabled:opacity-60"
          >
            {settledFace ? (
              <RotateCcw className="h-4 w-4" />
            ) : (
              <Coins className="h-4 w-4" />
            )}
            <span>
              {flipping
                ? "Coin in the Air..."
                : settledFace
                  ? "Re-Flip Toss Coin"
                  : "Flip Toss Coin"}
            </span>
          </button>

          {settledFace && winningTeam ? (
            <div className="flex items-center gap-2 rounded-lg border border-[#059669]/60 bg-[#059669]/15 px-3 py-2 text-xs font-bold text-[#059669]">
              <Trophy className="h-4 w-4 shrink-0 text-[#059669]" />
              <span>
                {settledFace}: <strong className="text-[#0F172A]">{winningTeam.name}</strong> won the toss
              </span>
            </div>
          ) : (
            <p className="text-center text-[11px] text-[#64748B]">
              {flipping
                ? "Waiting for coin call..."
                : "Flip to auto-select the toss winner below."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

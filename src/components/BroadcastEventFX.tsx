"use client";

import type { CSSProperties } from "react";

export type BroadcastEventType =
  | "FOUR"
  | "SIX"
  | "WICKET"
  | "WIDE"
  | "NO_BALL"
  | "BYE";

export interface BroadcastPlayerCallout {
  roleLabel: string;
  name: string;
  stat?: string;
}

export interface BroadcastEventPayload {
  id: string;
  type: BroadcastEventType;
  headline: string;
  subline: string;
  badge?: string;
  primaryPlayer?: BroadcastPlayerCallout;
  secondaryPlayer?: BroadcastPlayerCallout;
}

interface BroadcastEventFXProps {
  event: BroadcastEventPayload | null;
}

const SPARK_OFFSETS: Array<{ tx: string; ty: string; delay: string }> = [
  { tx: "-96px", ty: "-58px", delay: "0s" },
  { tx: "98px", ty: "-62px", delay: "0.08s" },
  { tx: "-114px", ty: "16px", delay: "0.14s" },
  { tx: "118px", ty: "18px", delay: "0.18s" },
  { tx: "-74px", ty: "64px", delay: "0.22s" },
  { tx: "78px", ty: "60px", delay: "0.12s" },
  { tx: "0px", ty: "-82px", delay: "0.05s" },
  { tx: "0px", ty: "76px", delay: "0.2s" },
];

export function BroadcastEventFX({ event }: BroadcastEventFXProps) {
  if (!event) return null;

  const isFour = event.type === "FOUR";
  const isSix = event.type === "SIX";
  const isWicket = event.type === "WICKET";
  const isWide = event.type === "WIDE";
  const isNoBall = event.type === "NO_BALL";
  const isBye = event.type === "BYE";

  const backdropGradient = isFour
    ? "radial-gradient(circle at 50% 50%, rgba(16,185,129,0.42) 0%, rgba(17,24,39,0.88) 52%, rgba(9,13,22,0.96) 100%)"
    : isSix
      ? "radial-gradient(circle at 50% 50%, rgba(16,185,129,0.5) 0%, rgba(37,99,235,0.65) 45%, rgba(9,13,22,0.96) 100%)"
      : isWicket
        ? "radial-gradient(circle at 50% 50%, rgba(239,68,68,0.52) 0%, rgba(127,29,29,0.72) 45%, rgba(9,13,22,0.96) 100%)"
        : isNoBall
          ? "radial-gradient(circle at 50% 50%, rgba(249,115,22,0.48) 0%, rgba(154,52,18,0.58) 42%, rgba(9,13,22,0.96) 100%)"
          : isWide
            ? "radial-gradient(circle at 50% 50%, rgba(37,99,235,0.44) 0%, rgba(17,24,39,0.88) 52%, rgba(9,13,22,0.96) 100%)"
            : "radial-gradient(circle at 50% 50%, rgba(37,99,235,0.38) 0%, rgba(17,24,39,0.88) 55%, rgba(9,13,22,0.96) 100%)";

  const ringPrimary = isWicket
    ? "border-[#EF4444]/85"
    : isNoBall
      ? "border-[#F97316]/90"
      : isFour || isSix
        ? "border-[#10B981]/90"
        : "border-[#2563EB]/90";

  const badgeStyle = isWicket
    ? "border-red-300/80 bg-[#EF4444] text-white"
    : isNoBall
      ? "border-orange-300 bg-[#F97316] text-slate-950"
      : isWide
        ? "border-blue-400 bg-[#2563EB] text-white"
        : isBye
          ? "border-slate-300/70 bg-[#111827] text-blue-300"
          : isSix
            ? "border-emerald-200 bg-[#10B981] text-slate-950"
            : "border-[#10B981] bg-[#090D16]/90 text-[#10B981]";

  return (
    <div
      key={event.id}
      aria-live="assertive"
      className={`pointer-events-none absolute inset-0 z-30 flex items-center justify-center overflow-hidden rounded-2xl ${
        isNoBall ? "animate-fx-overlay-5s" : "animate-fx-overlay"
      } ${isWicket || isNoBall ? "animate-fx-wicket-shake" : ""}`}
    >
      {/* Dynamic Backdrop */}
      <div
        className="absolute inset-0 backdrop-blur-[3px]"
        style={{ background: backdropGradient }}
      />

      {/* Laser Speed Streaks (FOUR, SIX, WIDE, BYE) */}
      {(isFour || isSix || isWide || isBye) && (
        <>
          <div className="animate-fx-streak absolute top-[18%] h-1.5 w-2/3 rounded-full bg-gradient-to-r from-transparent via-[#28C5E5] to-white opacity-80" />
          <div
            className="animate-fx-streak absolute bottom-[22%] h-1 w-1/2 rounded-full bg-gradient-to-r from-transparent via-white to-[#28C5E5] opacity-70"
            style={{ animationDelay: "0.28s" }}
          />
          <div
            className="animate-fx-streak absolute top-[50%] h-[3px] w-3/4 rounded-full bg-gradient-to-r from-transparent via-[#28C5E5]/80 to-transparent"
            style={{ animationDelay: "0.45s" }}
          />
        </>
      )}

      {/* NO BALL Siren Side Bars */}
      {isNoBall && (
        <>
          <div className="animate-fx-siren absolute inset-y-0 left-0 w-3 bg-gradient-to-r from-amber-400 via-red-500 to-transparent" />
          <div className="animate-fx-siren absolute inset-y-0 right-0 w-3 bg-gradient-to-l from-amber-400 via-red-500 to-transparent" />
        </>
      )}

      {/* Expanding Shockwave Rings */}
      <div
        className={`animate-fx-shockwave absolute h-40 w-40 rounded-full border-2 ${ringPrimary}`}
      />
      <div
        className={`animate-fx-shockwave absolute h-40 w-40 rounded-full border-2 ${
          isWicket ? "border-white/70" : "border-white/80"
        }`}
        style={{ animationDelay: "0.35s" }}
      />

      {/* SIX: Soaring Ball Arc + Spark Burst */}
      {isSix && (
        <>
          <div className="animate-fx-six-arc absolute flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#28C5E5] shadow-[0_0_24px_#28C5E5]">
            <span className="h-3.5 w-3.5 rounded-full bg-white" />
          </div>
          {SPARK_OFFSETS.map((spark, idx) => (
            <span
              key={idx}
              style={
                {
                  "--tx": spark.tx,
                  "--ty": spark.ty,
                  animationDelay: spark.delay,
                } as CSSProperties
              }
              className="animate-fx-spark absolute h-2.5 w-2.5 rounded-full bg-white shadow-[0_0_14px_#28C5E5]"
            />
          ))}
        </>
      )}

      {/* Center Kinetic Broadcast Emblem */}
      <div className="relative z-10 flex flex-col items-center px-6 text-center">
        {isWicket ? (
          /* Animated Shattering Stumps SVG */
          <div className="mb-2 flex items-center justify-center">
            <svg
              width="86"
              height="68"
              viewBox="0 0 86 68"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="drop-shadow-[0_0_16px_rgba(239,68,68,0.85)]"
            >
              <rect
                x="21"
                y="12"
                width="18"
                height="4.5"
                rx="2"
                fill="#FFFFFF"
                className="animate-fx-bail-left"
              />
              <rect
                x="47"
                y="12"
                width="18"
                height="4.5"
                rx="2"
                fill="#28C5E5"
                className="animate-fx-bail-right"
              />
              <rect x="24" y="18" width="6" height="44" rx="2.5" fill="#FFFFFF" />
              <rect x="40" y="18" width="6" height="44" rx="2.5" fill="#FFFFFF" />
              <rect
                x="56"
                y="18"
                width="6"
                height="44"
                rx="2.5"
                fill="#EF4444"
                className="animate-fx-stump-tilt"
              />
            </svg>
          </div>
        ) : isWide ? (
          /* WIDE: Animated Umpire Arms-Out Signal + Expanding Wide Guidelines */
          <div className="mb-2 flex flex-col items-center">
            <svg
              width="148"
              height="64"
              viewBox="0 0 148 64"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="animate-fx-wide-expand drop-shadow-[0_0_18px_rgba(40,197,229,0.9)]"
            >
              {/* Left & Right Wide Chevrons */}
              <path
                d="M24 22L10 32L24 42"
                stroke="#28C5E5"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M124 22L138 32L124 42"
                stroke="#28C5E5"
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Umpire Head */}
              <circle cx="74" cy="14" r="7.5" fill="#FFFFFF" />
              {/* Umpire Arms Extended Wide */}
              <line
                x1="34"
                y1="30"
                x2="114"
                y2="30"
                stroke="#28C5E5"
                strokeWidth="6.5"
                strokeLinecap="round"
              />
              {/* Umpire Torso */}
              <rect x="66" y="25" width="16" height="28" rx="6" fill="#FFFFFF" />
            </svg>
            <span
              className="font-mono text-4xl font-black tracking-wider text-white sm:text-5xl"
              style={{ textShadow: "0 0 24px #28C5E5" }}
            >
              WIDE +1
            </span>
          </div>
        ) : isNoBall ? (
          /* NO BALL: Animated Crease Overstep + Free Hit Siren */
          <div className="mb-2 flex flex-col items-center">
            <svg
              width="136"
              height="60"
              viewBox="0 0 136 60"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="drop-shadow-[0_0_18px_rgba(245,158,11,0.9)]"
            >
              {/* Popping Crease Line Flashing */}
              <line
                x1="14"
                y1="44"
                x2="122"
                y2="44"
                stroke="#FFFFFF"
                strokeWidth="4"
                strokeDasharray="8 6"
                className="animate-fx-crease"
              />
              {/* Overstep Marker Zone */}
              <rect
                x="56"
                y="22"
                width="36"
                height="16"
                rx="8"
                fill="#EF4444"
                stroke="#F59E0B"
                strokeWidth="2.5"
                className="animate-fx-siren"
              />
              {/* Siren Arcs */}
              <path
                d="M42 18C52 8 84 8 94 18"
                stroke="#F59E0B"
                strokeWidth="3.5"
                strokeLinecap="round"
                className="animate-fx-siren"
              />
            </svg>
            <span
              className="font-mono text-4xl font-black tracking-wider text-amber-300 sm:text-5xl"
              style={{ textShadow: "0 0 26px rgba(245,158,11,0.9)" }}
            >
              NO BALL · FREE HIT
            </span>
          </div>
        ) : isBye ? (
          /* BYE: Animated Umpire Raised Open Hand Signal */
          <div className="mb-2 flex flex-col items-center animate-fx-bye-rise">
            <svg
              width="96"
              height="64"
              viewBox="0 0 96 64"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              className="drop-shadow-[0_0_18px_rgba(40,197,229,0.85)]"
            >
              {/* Raised Palm Silhouette */}
              <path
                d="M40 34V16C40 13.8 41.8 12 44 12C46.2 12 48 13.8 48 16V26M48 26V13C48 10.8 49.8 9 52 9C54.2 9 56 10.8 56 13V26M56 26V16C56 13.8 57.8 12 60 12C62.2 12 64 13.8 64 16V37C64 46.5 56.8 54 47.5 54C39.2 54 33 48 31 40L28 30C27.2 27.6 28.8 25 31.3 24.8C33.4 24.6 35.3 25.9 36 27.9L40 34Z"
                stroke="#28C5E5"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="rgba(40,197,229,0.22)"
              />
              {/* Speed glide curve behind hand */}
              <path
                d="M14 48C26 44 68 44 82 28"
                stroke="#FFFFFF"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray="5 5"
              />
            </svg>
            <span
              className="font-mono text-4xl font-black tracking-wider text-white sm:text-5xl"
              style={{ textShadow: "0 0 24px #28C5E5" }}
            >
              BYE EXTRA
            </span>
          </div>
        ) : (
          /* FOUR / SIX Giant Number */
          <div className="relative mb-1 flex items-center justify-center">
            <span
              className="font-mono text-7xl font-black leading-none tracking-tighter text-white sm:text-8xl"
              style={{
                textShadow: isSix
                  ? "0 0 34px #10B981, 0 0 12px #FFFFFF, 0 6px 20px rgba(9,13,22,0.9)"
                  : "0 0 28px #10B981, 0 6px 18px rgba(9,13,22,0.9)",
              }}
            >
              {isSix ? "6" : "4"}
            </span>
          </div>
        )}

        <div
          className={`inline-flex items-center gap-2 rounded-md border px-4 py-1 text-xs font-black uppercase tracking-[0.28em] shadow-lg ${badgeStyle}`}
        >
          {event.badge ||
            (isWicket
              ? "OUT · WICKET!"
              : isSix
                ? "MAXIMUM SIX!"
                : isFour
                  ? "BOUNDARY FOUR!"
                  : isWide
                    ? "WIDE BALL · RE-BOWL"
                    : isNoBall
                      ? "NO BALL · FREE HIT!"
                      : "BYE · EXTRA RUNS")}
        </div>

        <h3 className="mt-2 font-display text-lg font-black tracking-tight text-white drop-shadow sm:text-2xl">
          {event.headline}
        </h3>

        {(event.primaryPlayer || event.secondaryPlayer) && (
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
            {event.primaryPlayer && (
              <div
                className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-left shadow-lg ${
                  isWicket
                    ? "border-[#EF4444]/80 bg-[#090D16]/95"
                    : "border-[#10B981]/70 bg-[#090D16]/95"
                }`}
              >
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                    isWicket
                      ? "bg-[#EF4444] text-white"
                      : isNoBall
                        ? "bg-[#F97316] text-slate-950"
                        : "bg-[#10B981] text-slate-950"
                  }`}
                >
                  {event.primaryPlayer.roleLabel}
                </span>
                <span className="font-display text-sm font-black text-white">
                  {event.primaryPlayer.name}
                </span>
                {event.primaryPlayer.stat && (
                  <span className="font-mono text-xs font-bold text-slate-300 tabular-nums">
                    {event.primaryPlayer.stat}
                  </span>
                )}
              </div>
            )}
            {event.secondaryPlayer && (
              <div className="flex items-center gap-2 rounded-md border border-[#1F2937] bg-[#090D16]/90 px-3 py-1.5 text-left shadow-lg">
                <span className="rounded bg-[#2563EB]/25 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-blue-200">
                  {event.secondaryPlayer.roleLabel}
                </span>
                <span className="font-display text-xs font-bold text-slate-100">
                  {event.secondaryPlayer.name}
                </span>
                {event.secondaryPlayer.stat && (
                  <span className="font-mono text-[11px] font-bold text-slate-300 tabular-nums">
                    {event.secondaryPlayer.stat}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        <p className="mt-2 max-w-md text-xs font-medium text-blue-100/95">
          {event.subline}
        </p>
      </div>
    </div>
  );
}

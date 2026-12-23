"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  animate,
  AnimatePresence,
  motion,
  useReducedMotion,
  type Variants,
} from "framer-motion";
import { Activity, Clock, ShieldCheck, Trophy, Users } from "lucide-react";

export const adminStaggerContainer: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.04,
      delayChildren: 0.02,
    },
  },
};

export const adminFadeSlideUp: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.22,
      ease: [0.22, 1, 0.36, 1],
    },
  },
};

/**
 * Smooth animated integer count-up respecting `prefers-reduced-motion`.
 */
export function AnimatedCounter({
  value,
  className = "",
}: {
  value: number;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();
  const prevRef = useRef<number>(0);
  const [display, setDisplay] = useState<number>(prefersReduced ? value : 0);

  useEffect(() => {
    if (prefersReduced) {
      setDisplay(value);
      prevRef.current = value;
      return;
    }

    const from = prevRef.current;
    prevRef.current = value;

    const controls = animate(from, value, {
      duration: 0.55,
      ease: "easeOut",
      onUpdate: (latest) => setDisplay(Math.round(latest)),
    });

    return () => controls.stop();
  }, [value, prefersReduced]);

  return (
    <span className={`font-mono tabular-nums ${className}`}>
      {display.toLocaleString("en-IN")}
    </span>
  );
}

interface AdminKpiItem {
  id: string;
  label: string;
  value: number;
  sublabel: string;
  accent: "blue" | "green" | "orange" | "slate";
  icon: "users" | "teams" | "matches" | "pending";
}

export function AdminKpiSummary({
  totalUsers,
  totalTeams,
  totalMatches,
  liveMatches,
  pendingActions,
  pendingRegistrations,
  openMessages,
}: {
  totalUsers: number;
  totalTeams: number;
  totalMatches: number;
  liveMatches: number;
  pendingActions: number;
  pendingRegistrations: number;
  openMessages: number;
}) {
  const prefersReduced = useReducedMotion();

  const items: AdminKpiItem[] = [
    {
      id: "users",
      label: "Registered Users",
      value: totalUsers,
      sublabel: "Role-gated accounts",
      accent: "blue",
      icon: "users",
    },
    {
      id: "teams",
      label: "Active Franchises",
      value: totalTeams,
      sublabel: "Auction purses tracked",
      accent: "green",
      icon: "teams",
    },
    {
      id: "matches",
      label: "Tournament Matches",
      value: totalMatches,
      sublabel: liveMatches > 0 ? `${liveMatches} live right now` : "Scheduled & completed",
      accent: liveMatches > 0 ? "orange" : "slate",
      icon: "matches",
    },
    {
      id: "pending",
      label: "Pending Actions",
      value: pendingActions,
      sublabel: `${pendingRegistrations} approvals · ${openMessages} desk tickets`,
      accent: pendingActions > 0 ? "orange" : "green",
      icon: "pending",
    },
  ];

  const accentClasses: Record<AdminKpiItem["accent"], { icon: string; val: string; border: string }> = {
    blue: {
      icon: "bg-[#1D4ED8]/10 text-[#1D4ED8] border-[#1D4ED8]/25",
      val: "text-[#0F172A]",
      border: "border-[#E2E8F0]",
    },
    green: {
      icon: "bg-[#059669]/10 text-[#059669] border-[#059669]/25",
      val: "text-[#059669]",
      border: "border-[#E2E8F0]",
    },
    orange: {
      icon: "bg-[#EA580C]/10 text-[#EA580C] border-[#EA580C]/25",
      val: "text-[#EA580C]",
      border: "border-[#EA580C]/35",
    },
    slate: {
      icon: "bg-[#EEF2F7] text-[#334155] border-[#E2E8F0]",
      val: "text-[#0F172A]",
      border: "border-[#E2E8F0]",
    },
  };

  const renderIcon = (kind: AdminKpiItem["icon"]) => {
    switch (kind) {
      case "users":
        return <Users className="h-4 w-4" />;
      case "teams":
        return <ShieldCheck className="h-4 w-4" />;
      case "matches":
        return <Trophy className="h-4 w-4" />;
      case "pending":
        return pendingActions > 0 ? (
          <Clock className="h-4 w-4" />
        ) : (
          <Activity className="h-4 w-4" />
        );
    }
  };

  return (
    <motion.section
      aria-label="Admin KPI Summary"
      variants={prefersReduced ? undefined : adminStaggerContainer}
      initial={prefersReduced ? false : "hidden"}
      animate="visible"
      className="grid grid-cols-2 gap-3 lg:grid-cols-4"
    >
      {items.map((item) => {
        const tone = accentClasses[item.accent];
        return (
          <motion.div
            key={item.id}
            variants={prefersReduced ? undefined : adminFadeSlideUp}
            className={`rounded-xl border ${tone.border} bg-[#FFFFFF] p-4 shadow-[0_2px_12px_rgba(15,23,42,0.06)]`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                {item.label}
              </span>
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-lg border ${tone.icon}`}
              >
                {renderIcon(item.icon)}
              </span>
            </div>
            <div className={`mt-2 text-2xl font-black ${tone.val}`}>
              <AnimatedCounter value={item.value} />
            </div>
            <p className="mt-1 truncate text-[11px] text-[#64748B]">
              {item.sublabel}
            </p>
          </motion.div>
        );
      })}
    </motion.section>
  );
}

export function AdminTabPanel({
  activeKey,
  children,
}: {
  activeKey: string;
  children: ReactNode;
}) {
  const prefersReduced = useReducedMotion();

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={activeKey}
        initial={prefersReduced ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
        transition={{ duration: prefersReduced ? 0 : 0.16, ease: "easeOut" }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

export function AdminSkeletonShimmer({ rows = 4 }: { rows?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading admin data"
      className="broadcast-card space-y-4 p-6"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
        <div className="space-y-2">
          <div className="h-4 w-48 animate-pulse rounded bg-[#E2E8F0]" />
          <div className="h-3 w-72 animate-pulse rounded bg-[#EEF2F7]" />
        </div>
        <div className="h-8 w-28 animate-pulse rounded-lg bg-[#E2E8F0]" />
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="flex items-center justify-between gap-4 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5"
          >
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 animate-pulse rounded-lg bg-[#E2E8F0]" />
              <div className="space-y-1.5">
                <div className="h-3.5 w-36 animate-pulse rounded bg-[#E2E8F0]" />
                <div className="h-2.5 w-52 animate-pulse rounded bg-[#EEF2F7]" />
              </div>
            </div>
            <div className="h-7 w-20 animate-pulse rounded-md bg-[#E2E8F0]" />
          </div>
        ))}
      </div>
    </div>
  );
}

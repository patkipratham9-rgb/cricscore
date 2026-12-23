"use client";

import type { ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

/**
 * GPU-composited tabular-nums score / bid transition.
 * Only animates transform (translateY) and opacity when value changes.
 */
export function AnimatedMetricValue({
  value,
  className = "",
}: {
  value: string | number;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const str = String(value);

  if (reduced) {
    return <span className={`tabular-nums ${className}`}>{str}</span>;
  }

  return (
    <span className={`relative inline-flex overflow-hidden align-baseline tabular-nums ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={str}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2, ease: EASE_OUT }}
          className="inline-block tabular-nums"
        >
          {str}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/**
 * Shared-layout animated tab indicator pill using Framer Motion layoutId.
 */
export function MotionTabPill({
  layoutId,
  className = "absolute inset-0 rounded-lg bg-[#1D4ED8]",
}: {
  layoutId: string;
  className?: string;
}) {
  return (
    <motion.span
      layoutId={layoutId}
      aria-hidden="true"
      transition={{ type: "spring", stiffness: 460, damping: 36 }}
      className={className}
    />
  );
}

/**
 * Smooth GPU-composited tab panel switcher using AnimatePresence.
 */
export function MotionTabContent({
  tabKey,
  children,
  className = "",
}: {
  tabKey: string;
  children: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={tabKey}
        initial={reduced ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reduced ? { opacity: 0 } : { opacity: 0, y: -4 }}
        transition={{ duration: 0.18, ease: EASE_OUT }}
        className={className}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/**
 * Staggered grid / list container for dashboard cards and rows (GPU transform + opacity only).
 */
export function StaggerContainer({
  children,
  className = "",
  stagger = 0.04,
}: {
  children: ReactNode;
  className?: string;
  stagger?: number;
}) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      initial={reduced ? false : "hidden"}
      animate="visible"
      variants={{
        hidden: {},
        visible: {
          transition: {
            staggerChildren: reduced ? 0 : stagger,
          },
        },
      }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const reduced = useReducedMotion();

  return (
    <motion.div
      variants={
        reduced
          ? { hidden: { opacity: 1 }, visible: { opacity: 1 } }
          : {
              hidden: { opacity: 0, y: 8 },
              visible: {
                opacity: 1,
                y: 0,
                transition: { duration: 0.24, ease: EASE_OUT },
              },
            }
      }
      className={className}
    >
      {children}
    </motion.div>
  );
}

/**
 * GPU-composited skeleton loading placeholder (opacity pulse only).
 */
export function BroadcastSkeleton({
  rows = 3,
  className = "",
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-label="Loading broadcast data"
      className={`space-y-3 ${className}`}
    >
      {Array.from({ length: rows }).map((_, i) => (
        <motion.div
          key={i}
          animate={{ opacity: [0.45, 0.85, 0.45] }}
          transition={{
            duration: 1.4,
            repeat: Infinity,
            ease: "easeInOut",
            delay: i * 0.12,
          }}
          className="h-12 w-full rounded-xl border border-[#E2E8F0] bg-[#EEF2F7]"
        />
      ))}
    </div>
  );
}

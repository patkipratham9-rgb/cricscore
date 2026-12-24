"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Bell,
  Calendar,
  Check,
  CheckCheck,
  Flame,
  Gavel,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trophy,
  X,
} from "lucide-react";
import { useCookieConsent } from "@/components/CookieConsent";
import { formatDateTimeIST } from "@/lib/date-ist";
import {
  apiFetch,
  OP_NOTIFICATION_PREFS,
  OP_NOTIFICATIONS,
  REALTIME_STREAM_URL,
} from "@/lib/client-api";
import type {
  NotificationCategory,
  NotificationPreferenceRecord,
  SessionPayload,
  UserNotificationRecord,
} from "@/types";

interface SafeTeamSummary {
  id: string;
  name: string;
  short_code: string;
  primary_color: string;
}

interface NotificationBellProps {
  session: SessionPayload | null;
}

type PanelTab = "INBOX" | "PREFERENCES";
type CategoryFilter = "ALL" | NotificationCategory;

const BROADCAST_CHANNEL_NAME = "cs-sync-ch";

function getNotificationIcon(item: UserNotificationRecord) {
  if (item.event_type === "MATCH_WON") return Trophy;
  if (item.event_type === "PLAYER_REF_UPDATE") return Tag;
  if (item.event_type === "AUCTION_PHASE2_UNLOCKED") return Sparkles;
  if (item.category === "SCHEDULE") return Calendar;
  if (item.category === "AUCTION") return Gavel;
  return Flame;
}

function getCategoryAccent(category: NotificationCategory) {
  if (category === "SCHEDULE") {
    return "border-[#1D4ED8]/30 bg-[#1D4ED8]/10 text-[#1D4ED8]";
  }
  if (category === "AUCTION") {
    return "border-[#059669]/30 bg-[#059669]/10 text-[#059669]";
  }
  return "border-[#EA580C]/35 bg-[#EA580C]/10 text-[#C2410C]";
}

export function NotificationBell({ session }: NotificationBellProps) {
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();
  const { consent } = useCookieConsent();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<PanelTab>("INBOX");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("ALL");
  const [loading, setLoading] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);

  const [notifications, setNotifications] = useState<UserNotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [teams, setTeams] = useState<SafeTeamSummary[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreferenceRecord | null>(null);

  const fetchInbox = useCallback(async () => {
    if (!session) return;
    try {
      const res = await apiFetch(OP_NOTIFICATIONS, {
        method: "GET",
        query: { limit: 40 },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.notifications)) {
        setNotifications(data.notifications);
      }
      if (typeof data.unreadCount === "number") {
        setUnreadCount(data.unreadCount);
      }
      if (data.preferences) {
        setPrefs(data.preferences);
      }
      if (Array.isArray(data.teams)) {
        setTeams(data.teams);
      }
    } catch {
      // ignore transient network errors
    }
  }, [session]);

  const scheduleFetch = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      void fetchInbox();
    }, 350);
  }, [fetchInbox]);

  useEffect(() => {
    if (!session) {
      setNotifications([]);
      setUnreadCount(0);
      setPrefs(null);
      setOpen(false);
      return;
    }

    setLoading(true);
    void fetchInbox().finally(() => setLoading(false));

    // Listen to same-origin SSE updates + cross-tab broadcast channel
    let eventSource: EventSource | null = null;
    if (typeof window !== "undefined" && "EventSource" in window) {
      try {
        eventSource = new EventSource(REALTIME_STREAM_URL);
        eventSource.addEventListener("update", scheduleFetch);
      } catch {
        // fallback to periodic sync
      }
    }

    let channel: BroadcastChannel | null = null;
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        channel.onmessage = scheduleFetch;
      } catch {
        // ignore
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        scheduleFetch();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchInbox();
      }
    }, 15000);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibility);
      if (channel) channel.close();
      if (eventSource) eventSource.close();
    };
  }, [session, fetchInbox, scheduleFetch]);

  useEffect(() => {
    if (!open) return;
    void fetchInbox();
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open, fetchInbox]);

  const filteredNotifications = useMemo(() => {
    if (categoryFilter === "ALL") return notifications;
    return notifications.filter((n) => n.category === categoryFilter);
  }, [notifications, categoryFilter]);

  if (!session) return null;

  async function handleMarkAllRead() {
    if (unreadCount === 0) return;
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((n) =>
        n.is_read ? n : { ...n, is_read: true, read_at: nowIso }
      )
    );
    setUnreadCount(0);
    try {
      await apiFetch(OP_NOTIFICATIONS, {
        method: "PATCH",
        body: { markAll: true },
      });
    } catch {
      void fetchInbox();
    }
  }

  async function handleItemClick(item: UserNotificationRecord) {
    if (!item.is_read) {
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) =>
          n.id === item.id ? { ...n, is_read: true, read_at: nowIso } : n
        )
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      void apiFetch(OP_NOTIFICATIONS, {
        method: "PATCH",
        body: { ids: [item.id] },
      }).catch(() => {});
    }
    setOpen(false);
    if (item.href) {
      router.push(item.href);
    }
  }

  async function patchPreferences(
    patch: Partial<Omit<NotificationPreferenceRecord, "user_id" | "updated_at">>
  ) {
    if (!prefs) return;
    const optimistic: NotificationPreferenceRecord = {
      ...prefs,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    setPrefs(optimistic);
    setSavingPrefs(true);
    setSaveBanner(null);

    try {
      const res = await apiFetch(OP_NOTIFICATION_PREFS, {
        method: "PATCH",
        body: patch,
      });
      if (res.ok) {
        const data = await res.json();
        if (data.preferences) {
          setPrefs(data.preferences);
        }
        setSaveBanner("Preferences saved");
        setTimeout(() => setSaveBanner(null), 2000);
      } else {
        void fetchInbox();
      }
    } catch {
      void fetchInbox();
    } finally {
      setSavingPrefs(false);
    }
  }

  function handleToggleTeamFollow(teamId: string) {
    if (!prefs) return;
    const exists = prefs.followed_team_ids.includes(teamId);
    const nextIds = exists
      ? prefs.followed_team_ids.filter((id) => id !== teamId)
      : [...prefs.followed_team_ids, teamId];
    void patchPreferences({ followed_team_ids: nextIds });
  }

  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : "Notifications"
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`relative inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 ${
          open
            ? "border-[#1D4ED8] bg-[#1D4ED8]/10 text-[#1D4ED8]"
            : "border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#1D4ED8]/60 hover:bg-[#EEF2F7]"
        }`}
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        <AnimatePresence>
          {unreadCount > 0 && (
            <motion.span
              key={badgeText}
              initial={prefersReducedMotion ? { opacity: 1 } : { scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="pointer-events-none absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#DC2626] px-1 font-mono text-[10px] font-bold leading-none text-white tabular-nums shadow-sm"
            >
              {badgeText}
            </motion.span>
          )}
        </AnimatePresence>
      </button>

      <AnimatePresence>
        {open && (
          <motion.section
            role="dialog"
            aria-label="Match and Auction Notifications"
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -8, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: -6, scale: 0.98 }
            }
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-x-3 top-16 z-50 flex max-h-[calc(100vh-5.5rem)] flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-[0_18px_40px_rgba(15,23,42,0.16)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[420px]"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3">
              <div className="min-w-0">
                <h2 className="font-display text-sm font-bold text-[#0F172A]">
                  Live Alerts &amp; Schedule
                </h2>
                <p className="text-xs text-[#475569]">
                  IST (Asia/Kolkata) ·{" "}
                  <span className="font-mono font-semibold tabular-nums">
                    {unreadCount}
                  </span>{" "}
                  unread
                </p>
              </div>
              <div className="flex items-center gap-1">
                {activeTab === "INBOX" && unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F4F6FA] px-2.5 text-xs font-semibold text-[#1D4ED8] transition hover:bg-[#EEF2F7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                  >
                    <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Mark all read</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close notifications panel"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#475569] transition hover:bg-[#EEF2F7] hover:text-[#0F172A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Tab Switcher */}
            <div className="grid grid-cols-2 gap-1 border-b border-[#E2E8F0] bg-[#F4F6FA] p-1.5">
              {(
                [
                  { id: "INBOX" as const, label: "Inbox", icon: Bell },
                  {
                    id: "PREFERENCES" as const,
                    label: "Preferences",
                    icon: SlidersHorizontal,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                      isActive
                        ? "text-[#1D4ED8]"
                        : "text-[#475569] hover:text-[#0F172A]"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="notif-panel-tab"
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="absolute inset-0 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] shadow-sm"
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5" aria-hidden="true" />
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Body */}
            {activeTab === "INBOX" ? (
              <div className="flex min-h-0 flex-1 flex-col">
                {/* Category Filter Strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[#E2E8F0] px-3 py-2">
                  {(
                    [
                      { id: "ALL" as const, label: "All" },
                      { id: "SCHEDULE" as const, label: "Schedule" },
                      { id: "MOMENT" as const, label: "Moments" },
                      { id: "AUCTION" as const, label: "Auction" },
                    ] as const
                  ).map((chip) => {
                    const active = categoryFilter === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setCategoryFilter(chip.id)}
                        className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full border px-3.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                          active
                            ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                            : "border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:bg-[#EEF2F7] hover:text-[#0F172A]"
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>

                {/* Notifications List */}
                <div className="flex-1 divide-y divide-[#E2E8F0] overflow-y-auto">
                  {loading && notifications.length === 0 ? (
                    <div className="space-y-3 p-4">
                      {[1, 2, 3].map((idx) => (
                        <div
                          key={idx}
                          className="h-16 animate-pulse rounded-xl bg-[#EEF2F7]"
                        />
                      ))}
                    </div>
                  ) : filteredNotifications.length === 0 ? (
                    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                      <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F4F6FA] text-[#475569]">
                        <Bell className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <p className="text-sm font-bold text-[#0F172A]">
                        No alerts yet
                      </p>
                      <p className="mt-1 text-xs text-[#475569]">
                        Schedule, match moments, and auction alerts appear here live.
                      </p>
                    </div>
                  ) : (
                    filteredNotifications.map((item, idx) => {
                      const Icon = getNotificationIcon(item);
                      const isUnread = !item.is_read;
                      return (
                        <motion.button
                          key={item.id}
                          type="button"
                          onClick={() => handleItemClick(item)}
                          initial={
                            prefersReducedMotion
                              ? { opacity: 1 }
                              : { opacity: 0, y: 6 }
                          }
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.16,
                            delay: prefersReducedMotion ? 0 : Math.min(idx * 0.025, 0.18),
                          }}
                          className={`flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-[#F4F6FA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1D4ED8] ${
                            isUnread ? "bg-[#1D4ED8]/[0.04]" : "bg-[#FFFFFF]"
                          }`}
                        >
                          <div
                            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${getCategoryAccent(
                              item.category
                            )}`}
                          >
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-bold leading-snug text-[#0F172A]">
                                {item.title}
                              </p>
                              {isUnread && (
                                <span
                                  aria-label="Unread"
                                  className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#1D4ED8]"
                                />
                              )}
                            </div>
                            <p className="mt-0.5 text-xs leading-relaxed text-[#475569]">
                              {item.body}
                            </p>
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[#475569]">
                              <span className="font-mono tabular-nums">
                                {formatDateTimeIST(item.created_at, { short: true })}
                              </span>
                              {item.reference_id && (
                                <span className="rounded border border-[#1D4ED8]/30 bg-[#1D4ED8]/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1D4ED8]">
                                  {item.reference_id}
                                </span>
                              )}
                            </div>
                          </div>
                        </motion.button>
                      );
                    })
                  )}
                </div>
              </div>
            ) : (
              /* Preferences Tab */
              <div className="flex-1 space-y-4 overflow-y-auto p-4">
                {saveBanner && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-[#059669]/35 bg-[#059669]/10 px-3 py-2 text-xs font-semibold text-[#059669]">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{saveBanner}</span>
                  </div>
                )}

                {!consent.preferences && (
                  <p className="rounded-lg border border-[#EA580C]/35 bg-[#EA580C]/10 px-3 py-2 text-[11px] font-semibold text-[#C2410C]">
                    Optional preference cookies are off. Account alert settings still sync server-side.
                  </p>
                )}

                {prefs && (
                  <>
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                        Alert Channels
                      </p>

                      {(
                        [
                          {
                            key: "schedule_enabled" as const,
                            label: "Schedule & Toss",
                            desc: "Match reminders (IST) and toss decisions.",
                            value: prefs.schedule_enabled,
                          },
                          {
                            key: "moments_enabled" as const,
                            label: "Match Moments",
                            desc: "Wickets, 50/100 milestones, final-over chases, results.",
                            value: prefs.moments_enabled,
                          },
                          {
                            key: "auction_enabled" as const,
                            label: "Live Auction & Phase 2",
                            desc: "Lot live, SOLD/UNSOLD calls, Phase 2 unlock.",
                            value: prefs.auction_enabled,
                          },
                          {
                            key: "player_reference_alerts" as const,
                            label: "Player Reference ID",
                            desc: "Alerts for your REG-XXXXXXXX lot status.",
                            value: prefs.player_reference_alerts,
                          },
                        ] as const
                      ).map((toggle) => (
                        <button
                          key={toggle.key}
                          type="button"
                          role="switch"
                          aria-checked={toggle.value}
                          disabled={savingPrefs}
                          onClick={() =>
                            void patchPreferences({ [toggle.key]: !toggle.value })
                          }
                          className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#F4F6FA] px-3 py-2.5 text-left transition hover:border-[#1D4ED8]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] disabled:opacity-60"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#0F172A]">
                              {toggle.label}
                            </p>
                            <p className="mt-0.5 text-[11px] leading-snug text-[#475569]">
                              {toggle.desc}
                            </p>
                          </div>
                          <span
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                              toggle.value ? "bg-[#1D4ED8]" : "bg-[#CBD5E1]"
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                                toggle.value ? "translate-x-6" : "translate-x-1"
                              }`}
                            />
                          </span>
                        </button>
                      ))}
                    </div>

                    {/* Team Follow Filter */}
                    <div className="space-y-2 border-t border-[#E2E8F0] pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                          Followed Teams
                        </p>
                        {prefs.followed_team_ids.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              void patchPreferences({ followed_team_ids: [] })
                            }
                            className="inline-flex min-h-[44px] items-center px-2 text-xs font-semibold text-[#1D4ED8] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                          >
                            Follow all teams
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-[#475569]">
                        {prefs.followed_team_ids.length === 0
                          ? "Following all tournament franchises. Pick specific teams below to narrow alerts."
                          : `Receiving alerts for ${prefs.followed_team_ids.length} selected team${
                              prefs.followed_team_ids.length > 1 ? "s" : ""
                            } (plus your Player Reference ID).`}
                      </p>

                      {teams.length === 0 ? (
                        <p className="rounded-lg border border-[#E2E8F0] bg-[#F4F6FA] px-3 py-2 text-xs text-[#475569]">
                          No teams created yet.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {teams.map((team) => {
                            const selected = prefs.followed_team_ids.includes(
                              team.id
                            );
                            return (
                              <button
                                key={team.id}
                                type="button"
                                disabled={savingPrefs}
                                onClick={() => handleToggleTeamFollow(team.id)}
                                className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                                  selected
                                    ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                                    : "border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:bg-[#EEF2F7]"
                                }`}
                              >
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/40"
                                  style={{
                                    backgroundColor:
                                      team.primary_color || "#1D4ED8",
                                  }}
                                />
                                <span>{team.short_code}</span>
                                <span className="max-w-[120px] truncate opacity-85">
                                  {team.name}
                                </span>
                                {selected && (
                                  <Check
                                    className="h-3.5 w-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}

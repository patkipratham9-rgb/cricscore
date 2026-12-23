"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ChevronRight,
  Database,
  Gavel,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mail,
  Menu,
  Radio,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { MotionTabPill } from "@/components/MotionPrimitives";
import { NotificationBell } from "@/components/NotificationBell";
import { ThemeToggleButton } from "@/components/ThemeProvider";
import type { SessionPayload } from "@/types";
import type { RealtimeStatus } from "@/hooks/useRealtimeSync";
import { apiFetch, OP_AUTH_LOGOUT } from "@/lib/client-api";

interface NavbarProps {
  session: SessionPayload | null;
  realtimeStatus?: RealtimeStatus;
  tournamentName?: string;
}

export function Navbar({
  session,
  realtimeStatus = "sse-live",
  tournamentName = "CricScore",
}: NavbarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    function handleClickOutside(e: MouseEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [menuOpen]);

  async function handleLogout() {
    setMenuOpen(false);
    await apiFetch(OP_AUTH_LOGOUT, { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const navItems = [
    {
      href: "/dashboard",
      label: "Broadcast Hub",
      shortLabel: "Hub",
      icon: LayoutDashboard,
      visible: true,
    },
    {
      href: "/register-player",
      label: "Register for Auction",
      shortLabel: "Register",
      icon: UserPlus,
      visible: true,
    },
    {
      href: "/team",
      label: "Team Portal",
      shortLabel: "Team",
      icon: Users,
      visible: Boolean(
        session && (session.role === "TEAM" || session.role === "ADMIN")
      ),
    },
    {
      href: "/controller",
      label: "Match Controller",
      shortLabel: "Scorer",
      icon: Activity,
      visible: Boolean(
        session && (session.role === "CONTROLLER" || session.role === "ADMIN")
      ),
    },
    {
      href: "/auction/live",
      label: "Live Auction Room",
      shortLabel: "Live Auction",
      icon: Gavel,
      visible: !session || session.role === "USER" || session.role === "TEAM",
    },
    {
      href: "/auction",
      label: "Auction Console",
      shortLabel: "Auction",
      icon: Gavel,
      visible: Boolean(
        session && (session.role === "CONTROLLER" || session.role === "ADMIN")
      ),
    },
    {
      href: "/admin",
      label: "Admin Command",
      shortLabel: "Admin",
      icon: ShieldCheck,
      visible: Boolean(session && session.role === "ADMIN"),
    },
    {
      href: "/admin/database",
      label: "Database Inspector",
      shortLabel: "Database",
      icon: Database,
      visible: Boolean(session && session.role === "ADMIN"),
    },
    {
      href: "/contact",
      label: "Contact",
      shortLabel: "Contact",
      icon: Mail,
      visible: !session || session.role === "USER" || session.role === "TEAM",
    },
  ].filter((item) => item.visible);

  const roleBadgeColor: Record<string, string> = {
    ADMIN: "border-[#EA580C]/40 bg-[#EA580C]/10 text-[#EA580C]",
    TEAM: "border-[#1D4ED8]/40 bg-[#1D4ED8]/10 text-[#1D4ED8]",
    CONTROLLER: "border-[#059669]/40 bg-[#059669]/10 text-[#059669]",
    USER: "border-[#E2E8F0] bg-[#EEF2F7] text-[#64748B]",
  };

  return (
    <header
      ref={menuContainerRef}
      className="sticky top-0 z-40 border-b border-[#E2E8F0] bg-[#FFFFFF]/95 backdrop-blur-xl shadow-[0_2px_12px_rgba(15,23,42,0.06)]"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-6">
        {/* Left: Mobile/Tablet Menu Button + Clickable Brand Logo */}
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-drawer"
            onClick={() => setMenuOpen((v) => !v)}
            className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition lg:hidden ${
              menuOpen
                ? "border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-glow"
                : "border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#1D4ED8] hover:bg-[#EEF2F7]"
            }`}
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            <span className="hidden sm:inline">Menu</span>
          </button>

          <Link
            href="/dashboard"
            aria-label="CricScore Home"
            className="group flex min-w-0 items-center gap-2.5"
          >
            <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] shadow-[0_2px_8px_rgba(15,23,42,0.06)] transition group-hover:border-[#1D4ED8]/60">
              <Image
                src="/images/cricscore-mark.webp"
                alt="CricScore Logo"
                width={36}
                height={36}
                priority
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate font-display text-sm font-bold tracking-tight text-[#0F172A] sm:text-base">
                  {tournamentName}
                </span>
                <span className="hidden shrink-0 items-center gap-1 rounded-md border border-[#059669]/35 bg-[#059669]/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#059669] sm:inline-flex">
                  <Radio className="h-2.5 w-2.5 animate-pulse text-[#059669]" />
                  {realtimeStatus === "sse-live" ? "REALTIME" : "SYNC"}
                </span>
              </div>
              <p className="hidden truncate text-[10px] font-medium text-[#64748B] xl:block">
                Premier Stage • Every Ball on the Page • Bid &amp; Engage
              </p>
            </div>
          </Link>
        </div>

        {/* Center: Minimal Text-Only Desktop Navigation with layoutId Indicator */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-1 lg:flex"
        >
          {navItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                className={`relative rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                  active
                    ? "text-[#1D4ED8]"
                    : "text-[#64748B] hover:bg-[#EEF2F7] hover:text-[#0F172A]"
                }`}
              >
                {active && (
                  <MotionTabPill
                    layoutId="navbar-active-tab"
                    className="absolute inset-0 rounded-md bg-[#1D4ED8]/10"
                  />
                )}
                <span className="relative z-10">{item.shortLabel}</span>
              </Link>
            );
          })}
        </nav>

        {/* Right: Notifications, Theme Toggle, Account Identity & Sign In / Sign Out */}
        <div className="flex shrink-0 items-center gap-2">
          <NotificationBell session={session} />
          <ThemeToggleButton />
          {session ? (
            <div className="flex items-center gap-2">
              <Link
                href="/account"
                title="Account & Privacy Settings"
                className="hidden rounded-lg px-2 py-1 text-right transition hover:bg-[#EEF2F7] sm:block"
              >
                <p className="max-w-[130px] truncate text-xs font-semibold text-[#0F172A]">
                  {session.displayName}
                </p>
                <span
                  className={`inline-block rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                    roleBadgeColor[session.role] || roleBadgeColor.USER
                  }`}
                >
                  {session.role}
                  {session.role === "ADMIN" && session.twoFactorVerified ? " · 2FA" : ""}
                </span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                aria-label="Sign Out"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#0F172A] transition hover:border-[#DC2626]/50 hover:bg-[#DC2626]/10 hover:text-[#DC2626]"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-3.5 text-xs font-bold text-white shadow-glow transition hover:bg-[#1E40AF]"
            >
              <LogIn className="h-4 w-4" />
              <span>Sign In</span>
            </Link>
          )}
        </div>
      </div>

      {/* Mobile & Tablet Navigation Drawer */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            id="mobile-nav-drawer"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="border-t border-[#E2E8F0] bg-[#FFFFFF] px-4 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-[0_12px_28px_rgba(15,23,42,0.1)] lg:hidden"
          >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 rounded-md border border-[#059669]/40 bg-[#059669]/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#059669]">
              <Radio className="h-3 w-3 animate-pulse text-[#059669]" />
              {realtimeStatus === "sse-live" ? "REALTIME" : "SYNC"}
            </span>
            {session && (
              <span
                className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  roleBadgeColor[session.role] || roleBadgeColor.USER
                }`}
              >
                {session.displayName} ({session.role})
              </span>
            )}
          </div>

          <nav aria-label="Mobile navigation" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className={`flex min-h-[44px] items-center justify-between gap-2.5 rounded-lg px-3.5 py-2.5 text-sm font-semibold transition ${
                    active
                      ? "border border-[#1D4ED8]/30 bg-[#1D4ED8]/10 text-[#1D4ED8]"
                      : "border border-[#E2E8F0] bg-[#F4F6FA] text-[#0F172A] hover:bg-[#EEF2F7]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 ${active ? "text-[#1D4ED8]" : "text-[#64748B]"}`}
                    />
                    <span>{item.label}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[#64748B]" />
                </Link>
              );
            })}
          </nav>

          <div className="mt-4 space-y-2 border-t border-[#E2E8F0] pt-3.5">
            {session ? (
              <>
                <Link
                  href="/account"
                  onClick={() => setMenuOpen(false)}
                  className="broadcast-btn-secondary w-full text-xs"
                >
                  <ShieldCheck className="h-4 w-4 text-[#1D4ED8]" />
                  <span>Account &amp; Privacy Settings</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="broadcast-btn-danger w-full text-xs"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out ({session.username})</span>
                </button>
              </>
            ) : (
              <Link
                href="/login"
                onClick={() => setMenuOpen(false)}
                className="broadcast-btn-primary w-full text-xs"
              >
                <LogIn className="h-4 w-4" />
                <span>Sign In / Role Access</span>
              </Link>
            )}
          </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

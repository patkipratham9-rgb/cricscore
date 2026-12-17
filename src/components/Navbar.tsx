"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  ChevronRight,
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
  tournamentName = "Cricscore",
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

  // Only render navigation links relevant & accessible to the current user's role
  const navItems = [
    {
      href: "/dashboard",
      label: "Broadcast Hub",
      icon: LayoutDashboard,
      visible: true,
    },
    {
      href: "/register-player",
      label: "Register for Auction",
      icon: UserPlus,
      visible: true,
    },
    {
      href: "/team",
      label: "Team Portal",
      icon: Users,
      visible: Boolean(
        session && (session.role === "TEAM" || session.role === "ADMIN")
      ),
    },
    {
      href: "/controller",
      label: "Match Controller",
      icon: Activity,
      visible: Boolean(
        session && (session.role === "CONTROLLER" || session.role === "ADMIN")
      ),
    },
    {
      href: "/auction",
      label: "Live Auction",
      icon: Gavel,
      visible: Boolean(
        session && (session.role === "CONTROLLER" || session.role === "ADMIN")
      ),
    },
    {
      href: "/admin",
      label: "Admin Command",
      icon: ShieldCheck,
      visible: Boolean(session && session.role === "ADMIN"),
    },
    {
      href: "/contact",
      label: "Contact",
      icon: Mail,
      visible: !session || session.role === "USER" || session.role === "TEAM",
    },
  ].filter((item) => item.visible);

  const roleBadgeColor: Record<string, string> = {
    ADMIN: "border-[#F97316]/60 bg-[#F97316]/15 text-orange-300",
    TEAM: "border-[#2563EB]/60 bg-[#2563EB]/20 text-blue-300",
    CONTROLLER: "border-[#10B981]/60 bg-[#10B981]/15 text-emerald-300",
    USER: "border-[#1F2937] bg-[#111827] text-slate-300",
  };

  return (
    <header
      ref={menuContainerRef}
      className="sticky top-0 z-40 border-b border-[#1F2937] bg-[#090D16]/95 backdrop-blur-xl shadow-lg shadow-black/40"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Top-Left: Collapsible Menu Button + Clickable Brand Logo */}
        <div className="relative flex min-w-0 items-center gap-3">
          {/* Unified Menu Toggle Button (Top-Left on Desktop & Mobile) */}
          <button
            type="button"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={menuOpen}
            aria-controls="main-nav-menu"
            onClick={() => setMenuOpen((v) => !v)}
            className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-xs font-bold transition ${
              menuOpen
                ? "border-[#2563EB] bg-[#2563EB]/20 text-white shadow-glow"
                : "border-[#1F2937] bg-[#111827] text-slate-200 hover:border-[#2563EB] hover:text-white"
            }`}
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            <span className="hidden sm:inline">Menu</span>
          </button>

          {/* Desktop Left-Aligned Dropdown Menu Panel */}
          {menuOpen && (
            <div
              id="main-nav-menu"
              className="hidden md:block absolute left-0 top-12 z-50 w-72 rounded-xl border border-[#1F2937] bg-[#0B1120] p-2.5 shadow-2xl shadow-black/70"
            >
              <p className="px-2.5 pb-2 pt-1 text-[10px] font-bold uppercase tracking-widest text-slate-500">
                Navigation Menu
              </p>
              <nav aria-label="Main navigation" className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMenuOpen(false)}
                      className={`flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold transition ${
                        active
                          ? "border border-[#2563EB] bg-[#2563EB]/20 text-white shadow-glow"
                          : "border border-transparent text-slate-300 hover:border-[#1F2937] hover:bg-[#111827] hover:text-white"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 ${
                            active ? "text-[#2563EB]" : "text-slate-400"
                          }`}
                        />
                        <span>{item.label}</span>
                      </span>
                      <ChevronRight
                        className={`h-3.5 w-3.5 ${
                          active ? "text-[#2563EB]" : "text-slate-600"
                        }`}
                      />
                    </Link>
                  );
                })}
              </nav>
            </div>
          )}

          {/* Clickable Brand Logo */}
          <Link
            href="/dashboard"
            aria-label="Cricscore Home"
            className="group flex min-w-0 items-center gap-2.5"
          >
            <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-[#1F2937] bg-[#0B121E] shadow-glow transition group-hover:border-[#2563EB]/70">
              <Image
                src="/images/cricscore-mark.webp"
                alt="Cricscore Logo"
                width={40}
                height={40}
                priority
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate font-display text-sm font-bold tracking-wider text-white sm:text-base">
                  {tournamentName}
                </span>
                <span className="hidden shrink-0 items-center gap-1 rounded-md border border-[#10B981]/70 bg-[#10B981]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#10B981] shadow-glow-emerald sm:inline-flex">
                  <Radio className="h-3 w-3 animate-pulse text-[#10B981]" />
                  {realtimeStatus === "sse-live" ? "REALTIME" : "SYNC"}
                </span>
              </div>
              <p className="truncate text-[11px] font-medium text-slate-400">
                Premier Stage • Every Ball on the Page • Bid &amp; Engage
              </p>
            </div>
          </Link>
        </div>

        {/* Right Controls: Account & Auth */}
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="hidden items-center gap-2.5 md:flex">
            {session ? (
              <>
                <div className="text-right">
                  <p className="text-xs font-semibold text-white">
                    {session.displayName}
                  </p>
                  <div className="flex items-center justify-end gap-1.5">
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                        roleBadgeColor[session.role] || roleBadgeColor.USER
                      }`}
                    >
                      {session.role}
                      {session.role === "ADMIN" && session.twoFactorVerified
                        ? " · 2FA"
                        : ""}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F2937] bg-[#111827] px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-[#EF4444]/60 hover:bg-[#EF4444]/15 hover:text-red-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-bold text-white shadow-glow transition hover:bg-blue-500 sm:text-sm"
              >
                <LogIn className="h-4 w-4" />
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Full-Width Navigation Drawer */}
      {menuOpen && (
        <div
          id="mobile-nav-drawer"
          className="border-t border-[#1F2937] bg-[#0B1120] px-4 py-4 md:hidden"
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 rounded-md border border-[#10B981]/70 bg-[#10B981]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#10B981]">
              <Radio className="h-3 w-3 animate-pulse text-[#10B981]" />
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

          <nav aria-label="Mobile navigation" className="space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className={`flex items-center justify-between gap-2.5 rounded-lg px-3.5 py-2.5 text-sm font-semibold transition ${
                    active
                      ? "border border-[#2563EB] bg-[#2563EB]/20 text-white"
                      : "border border-transparent text-slate-300 hover:bg-[#111827] hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 ${active ? "text-[#2563EB]" : "text-slate-400"}`}
                    />
                    <span>{item.label}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-600" />
                </Link>
              );
            })}
          </nav>

          <div className="mt-4 border-t border-[#1F2937] pt-3.5">
            {session ? (
              <button
                type="button"
                onClick={handleLogout}
                className="broadcast-btn-danger w-full text-xs"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign Out ({session.username})</span>
              </button>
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
        </div>
      )}
    </header>
  );
}

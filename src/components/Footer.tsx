import Image from "next/image";
import Link from "next/link";
import { Mail, ShieldCheck } from "lucide-react";
import { CookiePreferencesTrigger } from "@/components/CookieConsent";

export function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="mt-14 border-t border-[#E2E8F0] bg-[#FFFFFF]">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
          <div className="space-y-3 md:col-span-2">
            <Link href="/dashboard" className="inline-flex items-center gap-2.5">
              <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] shadow-[0_2px_8px_rgba(15,23,42,0.06)]">
                <Image
                  src="/images/cricscore-mark.webp"
                  alt="CricScore Logo"
                  width={36}
                  height={36}
                  className="h-full w-full object-cover"
                />
              </span>
              <span className="font-display text-base font-bold tracking-wider text-[#0F172A]">
                CricScore
              </span>
            </Link>
            <p className="max-w-md text-xs leading-relaxed text-[#64748B]">
              Real-time sports tournament management, live ball-by-ball
              broadcast scoring, and franchise player auction operations.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
              <a
                href="mailto:01fe25bca104@kletech.ac.in"
                className="inline-flex items-center gap-1.5 font-medium text-[#0F172A] transition hover:text-[#1D4ED8]"
              >
                <Mail className="h-3.5 w-3.5 text-[#1D4ED8]" />
                <span>01fe25bca104@kletech.ac.in</span>
              </a>
            </div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#059669]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Protected Role-Based Access · Two-Factor Admin Security
            </p>
          </div>

          <div>
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#0F172A]">
              Tournament Portals
            </h2>
            <ul className="mt-3 space-y-2 text-xs text-[#64748B]">
              <li>
                <Link href="/dashboard" className="transition hover:text-[#1D4ED8]">
                  Live Broadcast Hub
                </Link>
              </li>
              <li>
                <Link href="/register-player" className="transition hover:text-[#1D4ED8]">
                  Player Auction Registration
                </Link>
              </li>
              <li>
                <Link href="/team" className="transition hover:text-[#1D4ED8]">
                  Team Operations Portal
                </Link>
              </li>
              <li>
                <Link href="/controller" className="transition hover:text-[#1D4ED8]">
                  Match Controller Console
                </Link>
              </li>
              <li>
                <Link href="/auction" className="transition hover:text-[#1D4ED8]">
                  Live Auction Console
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#0F172A]">
              Trust, Legal &amp; Discovery
            </h2>
            <ul className="mt-3 space-y-2 text-xs text-[#64748B]">
              <li>
                <Link
                  href="/contact"
                  className="inline-flex items-center gap-1.5 transition hover:text-[#1D4ED8]"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Contact Tournament Desk
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="transition hover:text-[#1D4ED8]">
                  Privacy Policy &amp; Security
                </Link>
              </li>
              <li>
                <Link href="/terms" className="transition hover:text-[#1D4ED8]">
                  Terms &amp; Conditions
                </Link>
              </li>
              <li>
                <CookiePreferencesTrigger className="transition hover:text-[#1D4ED8]" />
              </li>
              <li>
                <Link href="/login" className="transition hover:text-[#1D4ED8]">
                  Role Sign In / Fan Sign Up
                </Link>
              </li>
              <li>
                <a href="/sitemap.xml" className="transition hover:text-[#1D4ED8]">
                  XML Sitemap
                </a>
              </li>
              <li>
                <a href="/robots.txt" className="transition hover:text-[#1D4ED8]">
                  Robots Policy
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-5 text-[11px] text-[#64748B]">
          <p>© {currentYear} CricScore Tournament Operations. All rights reserved.</p>
          <p>Live Broadcast Scoring · Franchise Auction Operations</p>
        </div>
      </div>
    </footer>
  );
}

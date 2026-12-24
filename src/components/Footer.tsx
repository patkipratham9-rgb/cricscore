import Image from "next/image";
import Link from "next/link";
import { Mail } from "lucide-react";
import { CookiePreferencesTrigger } from "@/components/CookieConsent";

export function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="mt-14 border-t border-[#E2E8F0] bg-[#FFFFFF] pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
          <div className="space-y-3 md:col-span-2">
            <Link href="/dashboard" className="inline-flex items-center gap-2.5">
              <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#EEF2F7]">
                <Image
                  src="/images/cricscore-mark.webp"
                  alt="CricScore Logo"
                  width={36}
                  height={36}
                  className="h-full w-full object-cover"
                />
              </span>
              <span className="font-display text-base font-bold tracking-tight text-[#0F172A]">
                CricScore
              </span>
            </Link>
            <div>
              <a
                href="mailto:01fe25bca104@kletech.ac.in"
                className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-[#334155] transition hover:text-[#1D4ED8]"
              >
                <Mail className="h-3.5 w-3.5 text-[#1D4ED8]" aria-hidden="true" />
                <span>01fe25bca104@kletech.ac.in</span>
              </a>
            </div>
          </div>

          <div>
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#0F172A]">
              Portals
            </h2>
            <ul className="mt-2 space-y-1 text-xs text-[#64748B]">
              <li>
                <Link
                  href="/dashboard"
                  className="inline-flex min-h-[36px] items-center transition hover:text-[#1D4ED8]"
                >
                  Broadcast Hub
                </Link>
              </li>
              <li>
                <Link
                  href="/auction/live"
                  className="inline-flex min-h-[36px] items-center transition hover:text-[#1D4ED8]"
                >
                  Live Auction
                </Link>
              </li>
              <li>
                <Link
                  href="/register-player"
                  className="inline-flex min-h-[36px] items-center transition hover:text-[#1D4ED8]"
                >
                  Player Registration
                </Link>
              </li>
              <li>
                <Link
                  href="/team"
                  className="inline-flex min-h-[36px] items-center transition hover:text-[#1D4ED8]"
                >
                  Team Portal
                </Link>
              </li>
              <li>
                <Link
                  href="/controller"
                  className="inline-flex min-h-[36px] items-center transition hover:text-[#1D4ED8]"
                >
                  Match Controller
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#0F172A]">
              Legal &amp; Support
            </h2>
            <ul className="mt-2 space-y-1 text-xs text-[#64748B]">
              <li>
                <Link
                  href="/contact"
                  className="inline-flex min-h-[36px] items-center transition hover:text-[#1D4ED8]"
                >
                  Contact Desk
                </Link>
              </li>
              <li>
                <Link
                  href="/privacy"
                  className="inline-flex min-h-[36px] items-center transition hover:text-[#1D4ED8]"
                >
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link
                  href="/terms"
                  className="inline-flex min-h-[36px] items-center transition hover:text-[#1D4ED8]"
                >
                  Terms &amp; Conditions
                </Link>
              </li>
              <li>
                <CookiePreferencesTrigger className="inline-flex min-h-[36px] items-center transition hover:text-[#1D4ED8]" />
              </li>
              <li>
                <Link
                  href="/login"
                  className="inline-flex min-h-[36px] items-center transition hover:text-[#1D4ED8]"
                >
                  Sign In
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-4 text-[11px] text-[#64748B]">
          <p>© {currentYear} CricScore</p>
          <p>Live Scoring · Franchise Auction</p>
        </div>
      </div>
    </footer>
  );
}

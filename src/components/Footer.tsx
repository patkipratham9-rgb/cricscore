import Image from "next/image";
import Link from "next/link";
import { Mail, ShieldCheck } from "lucide-react";

export function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="mt-14 border-t border-[#1F2937] bg-[#090D16]/95">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
          <div className="space-y-3 md:col-span-2">
            <Link href="/dashboard" className="inline-flex items-center gap-2.5">
              <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-[#1F2937] bg-[#0B121E] shadow-glow">
                <Image
                  src="/images/cricscore-mark.webp"
                  alt="Cricscore Logo"
                  width={36}
                  height={36}
                  className="h-full w-full object-cover"
                />
              </span>
              <span className="font-display text-base font-bold tracking-wider text-white">
                Cricscore
              </span>
            </Link>
            <p className="max-w-md text-xs leading-relaxed text-slate-400">
              Real-time sports tournament management, live ball-by-ball
              broadcast scoring, and franchise player auction operations.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
              <a
                href="mailto:01fe25bca104@kletech.ac.in"
                className="inline-flex items-center gap-1.5 font-medium text-slate-300 transition hover:text-[#2563EB]"
              >
                <Mail className="h-3.5 w-3.5 text-[#2563EB]" />
                <span>01fe25bca104@kletech.ac.in</span>
              </a>
            </div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#10B981]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Protected Role-Based Access · Two-Factor Admin Security
            </p>
          </div>

          <div>
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-white">
              Tournament Portals
            </h2>
            <ul className="mt-3 space-y-2 text-xs text-slate-400">
              <li>
                <Link href="/dashboard" className="transition hover:text-[#2563EB]">
                  Live Broadcast Hub
                </Link>
              </li>
              <li>
                <Link href="/register-player" className="transition hover:text-[#2563EB]">
                  Player Auction Registration
                </Link>
              </li>
              <li>
                <Link href="/team" className="transition hover:text-[#2563EB]">
                  Team Operations Portal
                </Link>
              </li>
              <li>
                <Link href="/controller" className="transition hover:text-[#2563EB]">
                  Match Controller Console
                </Link>
              </li>
              <li>
                <Link href="/auction" className="transition hover:text-[#2563EB]">
                  Live Auction Console
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-white">
              Trust, Legal &amp; Discovery
            </h2>
            <ul className="mt-3 space-y-2 text-xs text-slate-400">
              <li>
                <Link
                  href="/contact"
                  className="inline-flex items-center gap-1.5 transition hover:text-[#2563EB]"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Contact Tournament Desk
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="transition hover:text-[#2563EB]">
                  Privacy Policy &amp; Security
                </Link>
              </li>
              <li>
                <Link href="/terms" className="transition hover:text-[#2563EB]">
                  Terms &amp; Conditions
                </Link>
              </li>
              <li>
                <Link href="/login" className="transition hover:text-[#2563EB]">
                  Role Sign In / Fan Sign Up
                </Link>
              </li>
              <li>
                <a href="/sitemap.xml" className="transition hover:text-[#2563EB]">
                  XML Sitemap
                </a>
              </li>
              <li>
                <a href="/robots.txt" className="transition hover:text-[#2563EB]">
                  Robots Policy
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-[#1F2937] pt-5 text-[11px] text-slate-500">
          <p>© {currentYear} Cricscore Tournament Operations. All rights reserved.</p>
          <p>Live Broadcast Scoring · Franchise Auction Operations</p>
        </div>
      </div>
    </footer>
  );
}

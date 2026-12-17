import type { Metadata } from "next";
import Link from "next/link";
import { Lock, Mail, ShieldCheck } from "lucide-react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
import { getTournamentConfig } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Privacy Policy & Data Security",
  description:
    "Read CricScore's privacy policy covering bcrypt password hashing, HttpOnly Strict session cookies, Admin 2FA, anti-bot protection, analytics, and user data rights.",
  alternates: {
    canonical: buildCanonicalUrl("/privacy"),
  },
  openGraph: {
    title: "Privacy Policy & Data Security | CricScore",
    description:
      "How CricScore protects user credentials, match telemetry, auction records, and contact submissions.",
    url: buildCanonicalUrl("/privacy"),
  },
};

export default async function PrivacyPolicyPage() {
  const [session, config] = await Promise.all([
    getServerSession(),
    getTournamentConfig(),
  ]);

  return (
    <div className="min-h-screen bg-[#F4F6FA] text-[#0F172A]">
      <Navbar session={session} tournamentName={config.tournament_name} />

      <main className="mx-auto max-w-4xl space-y-6 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Privacy Policy" },
          ]}
        />

        <article className="broadcast-card space-y-6 p-6 sm:p-8">
          <header className="border-b border-[#E2E8F0] pb-5">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#059669]/50 bg-[#059669]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#059669]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Last Updated: December 2026
            </span>
            <h1 className="mt-3 font-display text-3xl font-bold text-[#0F172A]">
              Privacy Policy &amp; Data Protection
            </h1>
            <p className="mt-2 text-sm text-[#64748B]">
              This policy explains how CricScore collects, secures, and uses
              information across our live tournament broadcast hub, franchise
              auction console, team portal, and contact desk.
            </p>
          </header>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              1. Information We Collect
            </h2>
            <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[#334155]">
              <li>
                <strong>Account Credentials:</strong> Username, email address,
                display name, assigned role (
                <code className="font-mono text-[#059669]">ADMIN</code>,{" "}
                <code className="font-mono text-[#059669]">TEAM</code>,{" "}
                <code className="font-mono text-[#059669]">CONTROLLER</code>, or{" "}
                <code className="font-mono text-[#059669]">USER</code>), and
                irreversibly hashed passwords (
                <code className="font-mono text-[#059669]">bcryptjs</code>, 12
                salt rounds). Plaintext passwords are never stored or logged.
              </li>
              <li>
                <strong>Security &amp; Anti-Abuse Telemetry:</strong> Failed
                login counters, temporary 15-minute lockout timestamps, IP
                rate-limit windows, and Cloudflare Turnstile verification tokens
                to prevent credential stuffing and automated bot attacks.
              </li>
              <li>
                <strong>Tournament &amp; Public Broadcast Data:</strong> Team
                rosters, coaching staff, match schedules, live ball-by-ball
                events, and franchise auction bids displayed publicly on{" "}
                <Link href="/dashboard" className="text-[#1D4ED8] hover:underline">
                  /dashboard
                </Link>
                .
              </li>
              <li>
                <strong>Contact Submissions:</strong> Name, email address,
                category, subject, and message submitted voluntarily via our{" "}
                <Link href="/contact" className="text-[#1D4ED8] hover:underline">
                  Contact Form
                </Link>
                .
              </li>
            </ul>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              2. Cookies &amp; Session Security
            </h2>
            <p className="text-sm leading-relaxed text-[#334155]">
              Authentication uses signed HS256 JWT cookies configured with{" "}
              <code className="font-mono text-[#059669]">HttpOnly</code>,{" "}
              <code className="font-mono text-[#059669]">SameSite=Strict</code>,
              and <code className="font-mono text-[#059669]">Secure</code>{" "}
              flags in HTTPS production environments. Administrator accounts
              additionally require RFC 6238 TOTP Two-Factor Authentication
              before a privileged session is granted.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              3. Analytics &amp; Third-Party Services
            </h2>
            <p className="text-sm leading-relaxed text-[#334155]">
              When enabled by the tournament operator, we use{" "}
              <strong>Google Analytics 4</strong> with IP anonymization to
              measure aggregate broadcast traffic and page performance,{" "}
              <strong>Cloudflare Turnstile</strong> for bot mitigation, and{" "}
              <strong>Supabase PostgreSQL &amp; Realtime</strong> for database
              storage and live WebSocket updates. We do not sell personal data
              to third parties.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              4. Data Retention &amp; Your Rights
            </h2>
            <p className="text-sm leading-relaxed text-[#334155]">
              You may request access to, correction of, or deletion of your
              personal account or contact inquiry records at any time. Submit a
              privacy request through our{" "}
              <Link href="/contact" className="font-semibold text-[#1D4ED8] hover:underline">
                Tournament Contact Desk
              </Link>{" "}
              selecting the <em>Privacy Request</em> category.
            </p>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-4">
            <div className="flex items-center gap-2.5 text-xs text-[#334155]">
              <Lock className="h-4 w-4 text-[#059669]" />
              <span>Questions about privacy, cookies, or account deletion?</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/terms" className="broadcast-btn-secondary py-2 text-xs">
                Terms &amp; Conditions
              </Link>
              <Link href="/contact" className="broadcast-btn-primary py-2 text-xs">
                <Mail className="h-3.5 w-3.5" />
                <span>Contact Privacy Desk</span>
              </Link>
            </div>
          </div>
        </article>
      </main>

      <Footer />
    </div>
  );
}

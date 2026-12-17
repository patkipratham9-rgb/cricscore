import type { Metadata } from "next";
import Link from "next/link";
import { FileText, Mail, Scale } from "lucide-react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { buildCanonicalUrl } from "@/lib/seo";
import { getServerSession } from "@/lib/security/auth-guard";
import { getTournamentConfig } from "@/lib/store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Terms and Conditions",
  description:
    "Official Terms and Conditions for Cricscore covering tournament participation, role-based account security, live scoring finality, franchise auction rules, and acceptable use.",
  alternates: {
    canonical: buildCanonicalUrl("/terms"),
  },
  openGraph: {
    title: "Terms and Conditions | Cricscore",
    description:
      "Rules governing access to Cricscore live scoring, franchise auctions, team portals, and tournament broadcasts.",
    url: buildCanonicalUrl("/terms"),
  },
};

export default async function TermsAndConditionsPage() {
  const [session, config] = await Promise.all([
    getServerSession(),
    getTournamentConfig(),
  ]);

  return (
    <div className="min-h-screen bg-[#090D16] text-slate-100">
      <Navbar session={session} tournamentName={config.tournament_name} />

      <main className="mx-auto max-w-4xl space-y-6 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Terms and Conditions" },
          ]}
        />

        <article className="broadcast-card space-y-6 p-6 sm:p-8">
          <header className="border-b border-[#1F2937] pb-5">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#2563EB]/50 bg-[#2563EB]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-blue-300">
              <Scale className="h-3.5 w-3.5" />
              Effective Date: December 2026
            </span>
            <h1 className="mt-3 font-display text-3xl font-bold text-white">
              Terms and Conditions
            </h1>
            <p className="mt-2 text-sm text-slate-400">
              These Terms and Conditions govern access to and use of{" "}
              {config.tournament_name} and the Cricscore live scoring,
              franchise auction, and tournament management web application.
            </p>
          </header>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-bold text-white">
              1. Acceptance of Terms
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              By viewing public match data on{" "}
              <Link href="/dashboard" className="text-[#2563EB] hover:underline">
                /dashboard
              </Link>
              , registering a fan account, or signing in with credentials issued
              for Team, Match Controller, or Administrator roles, you agree to
              comply with these Terms and Conditions and our{" "}
              <Link href="/privacy" className="text-[#2563EB] hover:underline">
                Privacy Policy
              </Link>
              . If you do not agree, do not use the platform.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-bold text-white">
              2. Accounts, Roles, and Security Responsibilities
            </h2>
            <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-300">
              <li>
                <strong>Credential Confidentiality:</strong> Team principals,
                match controllers, and tournament administrators are responsible
                for safeguarding issued usernames, passwords, and TOTP
                Two-Factor Authentication codes. Account sharing outside
                authorized personnel is prohibited.
              </li>
              <li>
                <strong>Access Enforcement:</strong> Role-based access controls
                restrict administrative, scoring, auction, and team roster
                actions to authorized accounts. Repeated failed sign-in attempts
                trigger automatic 15-minute account lockouts.
              </li>
              <li>
                <strong>Suspension:</strong> Tournament organizers may suspend
                or revoke any account that violates competition rules or
                compromises scoring integrity.
              </li>
            </ul>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-bold text-white">
              3. Live Scoring and Official Match Records
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Ball-by-ball updates, run rates, and match graphs are recorded by
              assigned Match Controllers during play. Player match statistics
              begin at zero for each fixture and are committed to career records
              only when a match is formally marked completed. Official
              tournament administrators retain final authority to correct
              scoring or standings discrepancies after match verification.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-bold text-white">
              4. Franchise Auction Rules and Purse Commitments
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              All franchise bids submitted through the Live Auction Console are
              subject to automated tiered increment schedules, remaining purse
              checks, and minimum squad slot reserves. Once the auction
              controller confirms a player as SOLD, the winning bid is deducted
              atomically from the franchise purse and the player assignment is
              binding unless explicitly overridden by a tournament
              administrator.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-bold text-white">
              5. Prohibited Conduct and Anti-Automation
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              You may not attempt to bypass authentication, circumvent bot
              verification or rate limits, scrape private API endpoints, inject
              unauthorized scoring or auction mutations, or disrupt real-time
              WebSocket and Server-Sent Event broadcast feeds.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-bold text-white">
              6. Availability and Limitation of Liability
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Cricscore is provided on an as-available basis. While real-time
              broadcast synchronization is engineered for low latency, brief
              network interruptions or third-party infrastructure outages may
              occur. Tournament operators are not liable for indirect or
              consequential losses arising from temporary feed delays or data
              corrections.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-bold text-white">
              7. Updates and Governing Inquiries
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Tournament organizers may update these Terms and Conditions prior
              to new seasons or regulatory changes. Questions regarding rule
              enforcement, credential disputes, or legal notices should be sent
              to the{" "}
              <Link href="/contact" className="font-semibold text-[#2563EB] hover:underline">
                Tournament Operations Desk
              </Link>
              .
            </p>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1F2937] bg-[#0C1220] p-4">
            <div className="flex items-center gap-2.5 text-xs text-slate-300">
              <FileText className="h-4 w-4 text-[#2563EB]" />
              <span>Need clarification on tournament rules or legal notices?</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/privacy" className="broadcast-btn-secondary py-2 text-xs">
                Privacy Policy
              </Link>
              <Link href="/contact" className="broadcast-btn-primary py-2 text-xs">
                <Mail className="h-3.5 w-3.5" />
                <span>Contact Desk</span>
              </Link>
            </div>
          </div>
        </article>
      </main>

      <Footer />
    </div>
  );
}

"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Mail,
  Search,
  Send,
  ShieldCheck,
} from "lucide-react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { DataUsageDisclosure } from "@/components/DataUsageDisclosure";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { notifyLiveUpdate, useRealtimeSync } from "@/hooks/useRealtimeSync";
import { apiFetch, OP_CONTACT_STATUS, OP_CONTACT_SUBMIT } from "@/lib/client-api";
import { formatDateTimeIST } from "@/lib/date-ist";
import type { ContactTicketStatus, SessionPayload } from "@/types";

interface TrackedTicket {
  id: string;
  ticket_code: string;
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
  status: ContactTicketStatus;
  admin_reply: string;
  created_at: string;
  updated_at: string;
}

interface ContactFormClientProps {
  session: SessionPayload | null;
  tournamentName: string;
}

export function ContactFormClient({
  session,
  tournamentName,
}: ContactFormClientProps) {
  const [name, setName] = useState(session?.displayName || "");
  const [email, setEmail] = useState(session?.email || "");
  const [category, setCategory] = useState("TOURNAMENT_OPS");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");

  // Honeypot anti-bot traps
  const [website, setWebsite] = useState("");
  const [companyFax, setCompanyFax] = useState("");

  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ticket, setTicket] = useState<{
    code: string;
    email: string;
    createdAt: string;
  } | null>(null);

  // Ticket Status Tracker State
  const [lookupCode, setLookupCode] = useState("");
  const [lookupEmail, setLookupEmail] = useState(session?.email || "");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [trackedTicket, setTrackedTicket] = useState<TrackedTicket | null>(null);

  const fetchTicketStatus = useCallback(
    async (code: string, targetEmail: string, silent = false) => {
      const cleanCode = code.trim();
      const cleanEmail = targetEmail.trim();
      if (!cleanCode || !cleanEmail) return;
      if (!silent) {
        setLookupLoading(true);
        setLookupError(null);
      }
      try {
        const res = await apiFetch(OP_CONTACT_STATUS, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ticketCode: cleanCode, email: cleanEmail }),
        });
        const out = await res.json();
        if (!res.ok) {
          if (!silent) {
            setTrackedTicket(null);
            setLookupError(out.error || "Ticket not found.");
          }
          return;
        }
        setTrackedTicket(out.ticket as TrackedTicket);
        setLookupError(null);
      } catch {
        if (!silent) {
          setLookupError("Network error while checking ticket progress.");
        }
      } finally {
        if (!silent) setLookupLoading(false);
      }
    },
    []
  );

  // Auto-refresh the currently displayed ticket whenever Admin updates it
  useRealtimeSync(
    useCallback(() => {
      if (trackedTicket) {
        void fetchTicketStatus(trackedTicket.ticket_code, trackedTicket.email, true);
      }
    }, [trackedTicket, fetchTicketStatus])
  );

  async function handleLookupSubmit(e: React.FormEvent) {
    e.preventDefault();
    await fetchTicketStatus(lookupCode, lookupEmail, false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!turnstileToken) {
      setError("Please complete the human verification check before submitting.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch(OP_CONTACT_SUBMIT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          category,
          subject,
          message,
          turnstileToken,
          website,
          company_fax: companyFax,
        }),
      });
      const out = await res.json();
      if (!res.ok) {
        setError(out.error || "Unable to submit message.");
        setTurnstileReset((v) => v + 1);
        return;
      }

      notifyLiveUpdate("contact");
      setTicket({ code: out.ticketCode, email, createdAt: out.createdAt });
      setLookupCode(out.ticketCode);
      setLookupEmail(email);
      setSubject("");
      setMessage("");
      setTurnstileReset((v) => v + 1);
    } catch {
      setError("Network error while sending message. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F4F6FA] text-[#0F172A]">
      <Navbar session={session} tournamentName={tournamentName} />

      <main className="mx-auto max-w-5xl space-y-6 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Contact Tournament Desk" },
          ]}
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Context & Direct Links */}
          <div className="space-y-4 lg:col-span-5">
            <div className="broadcast-card p-6 space-y-4">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#1D4ED8]/50 bg-[#1D4ED8]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#1D4ED8]">
                <Mail className="h-3.5 w-3.5" />
                Official Support Desk
              </span>
              <h1 className="font-display text-2xl font-bold text-[#0F172A] sm:text-3xl">
                Contact Tournament Operations
              </h1>
              <p className="text-sm leading-relaxed text-[#64748B]">
                Need help with franchise credentials, live scoring discrepancies,
                auction purse audits, media broadcast feeds, or privacy
                requests? Send us a message and get an immediate ticket ID.
              </p>

              <div className="space-y-3 border-t border-[#E2E8F0] pt-4 text-xs text-[#334155]">
                <a
                  href="mailto:01fe25bca104@kletech.ac.in"
                  className="flex items-center gap-2.5 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] px-3 py-2.5 transition hover:border-[#1D4ED8]/60 hover:text-[#0F172A]"
                >
                  <Mail className="h-4 w-4 text-[#1D4ED8]" />
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-[#64748B]">
                      Official Operations Email
                    </p>
                    <p className="font-mono font-bold text-[#0F172A]">01fe25bca104@kletech.ac.in</p>
                  </div>
                </a>
                <div className="flex items-center gap-2.5">
                  <Clock className="h-4 w-4 text-[#EA580C]" />
                  <span>Every inquiry is logged with a ticket reference number</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="h-4 w-4 text-[#059669]" />
                  <span>
                    Protected by Honeypot, IP Rate-Limiting &amp; Turnstile. See{" "}
                    <Link href="/privacy" className="text-[#1D4ED8] hover:underline">
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </div>
              </div>
            </div>

            <div className="broadcast-card p-5 space-y-2.5 text-xs">
              <h2 className="font-display text-sm font-bold text-[#0F172A]">
                Quick Portal Shortcuts
              </h2>
              <div className="flex flex-wrap gap-2">
                <Link href="/dashboard" className="broadcast-btn-secondary py-1.5 text-xs">
                  Live Broadcast Hub
                </Link>
                <Link href="/login" className="broadcast-btn-secondary py-1.5 text-xs">
                  Role Sign In
                </Link>
                <Link href="/privacy" className="broadcast-btn-secondary py-1.5 text-xs">
                  Privacy Policy
                </Link>
              </div>
            </div>
          </div>

          {/* Right Working Contact Form */}
          <div className="broadcast-card p-6 lg:col-span-7">
            {ticket ? (
              <div className="space-y-4 rounded-xl border border-[#059669]/50 bg-[#059669]/10 p-6 text-center">
                <CheckCircle2 className="mx-auto h-12 w-12 text-[#059669]" />
                <h2 className="font-display text-xl font-bold text-[#0F172A]">
                  Message Received!
                </h2>
                <p className="text-sm text-[#334155]">
                  Your inquiry has been saved and routed to the Tournament
                  Operations Desk.
                </p>
                <div className="mx-auto inline-block rounded-lg border border-[#059669]/50 bg-[#EEF2F7] px-4 py-2 font-mono text-sm font-bold text-[#059669]">
                  Ticket Reference: #{ticket.code}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      void fetchTicketStatus(ticket.code, ticket.email, false);
                    }}
                    className="broadcast-btn-primary text-xs"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>Track Ticket Progress</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTicket(null)}
                    className="broadcast-btn-secondary text-xs"
                  >
                    Send Another Message
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  Send a Message
                </h2>

                {/* Hidden Honeypot Anti-Bot Fields */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -left-[9999px] h-0 w-0 overflow-hidden opacity-0"
                >
                  <input
                    type="text"
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                  />
                  <input
                    type="text"
                    name="company_fax"
                    tabIndex={-1}
                    autoComplete="off"
                    value={companyFax}
                    onChange={(e) => setCompanyFax(e.target.value)}
                  />
                </div>

                {error && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#DC2626]/50 bg-[#DC2626]/15 p-3 text-xs text-[#DC2626]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="contact-name"
                      className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#64748B]"
                    >
                      Your Name
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Aarav Deshmukh"
                      className="broadcast-input"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="contact-email"
                      className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#64748B]"
                    >
                      Email Address
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@franchise.in"
                      className="broadcast-input"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="contact-category"
                      className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#64748B]"
                    >
                      Inquiry Category
                    </label>
                    <select
                      id="contact-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="broadcast-input"
                    >
                      <option value="TOURNAMENT_OPS">Tournament Operations</option>
                      <option value="FRANCHISE_AUCTION">Franchise Auction Desk</option>
                      <option value="SCORING_ISSUE">Live Scoring Discrepancy</option>
                      <option value="MEDIA_BROADCAST">Media &amp; Broadcast</option>
                      <option value="PRIVACY_REQUEST">Privacy / Data Request</option>
                      <option value="GENERAL">General Inquiry</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="contact-subject"
                      className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#64748B]"
                    >
                      Subject
                    </label>
                    <input
                      id="contact-subject"
                      type="text"
                      required
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Match #4 Scoring Query"
                      className="broadcast-input"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="contact-message"
                    className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#64748B]"
                  >
                    Message
                  </label>
                  <textarea
                    id="contact-message"
                    rows={5}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share full details, match number, or team reference..."
                    className="broadcast-input"
                  />
                </div>

                <DataUsageDisclosure variant="contact" />

                <TurnstileWidget
                  onVerify={setTurnstileToken}
                  resetSignal={turnstileReset}
                />

                <button
                  type="submit"
                  disabled={submitting}
                  className="broadcast-btn-primary w-full"
                >
                  <Send className="h-4 w-4" />
                  <span>
                    {submitting ? "Submitting Ticket..." : "Submit to Tournament Desk"}
                  </span>
                </button>
              </form>
            )}
          </div>
        </div>

        {/* TRACK INQUIRY PROGRESS SECTION */}
        <section className="broadcast-card p-6 space-y-5">
          <div className="border-b border-[#E2E8F0] pb-4">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              Track Inquiry Progress
            </h2>
            <p className="mt-1 text-xs text-[#64748B]">
              Enter your Ticket ID and Email Address to check live status updates
              and read official replies from the Tournament Operations Desk.
            </p>
          </div>

          <form
            onSubmit={handleLookupSubmit}
            className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end"
          >
            <div className="sm:col-span-4">
              <label
                htmlFor="lookup-ticket"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#64748B]"
              >
                Ticket ID
              </label>
              <input
                id="lookup-ticket"
                type="text"
                required
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value.toUpperCase())}
                placeholder="CRS-123ABC"
                className="broadcast-input font-mono uppercase"
              />
            </div>
            <div className="sm:col-span-5">
              <label
                htmlFor="lookup-email"
                className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[#64748B]"
              >
                Email Address
              </label>
              <input
                id="lookup-email"
                type="email"
                required
                value={lookupEmail}
                onChange={(e) => setLookupEmail(e.target.value)}
                placeholder="you@domain.com"
                className="broadcast-input"
              />
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={lookupLoading}
                className="broadcast-btn-primary w-full"
              >
                <Search className="h-4 w-4" />
                <span>{lookupLoading ? "Checking..." : "Check Status"}</span>
              </button>
            </div>
          </form>

          {lookupError && (
            <div className="flex items-start gap-2 rounded-xl border border-[#DC2626]/50 bg-[#DC2626]/15 p-3 text-xs text-[#DC2626]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
              <span>{lookupError}</span>
            </div>
          )}

          {trackedTicket && (() => {
            const stepIndex =
              trackedTicket.status === "RESOLVED"
                ? 2
                : trackedTicket.status === "IN_PROGRESS"
                  ? 1
                  : 0;
            const steps = [
              { label: "Received (Open)", idx: 0 },
              { label: "In Progress", idx: 1 },
              { label: "Resolved", idx: 2 },
            ];

            return (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-[#1D4ED8]/20 border border-[#1D4ED8]/50 px-2.5 py-0.5 font-mono text-xs font-bold text-[#1D4ED8]">
                      {trackedTicket.ticket_code}
                    </span>
                    <span
                      className={`rounded-md border px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider ${
                        trackedTicket.status === "RESOLVED"
                          ? "border-[#059669]/60 bg-[#059669]/15 text-[#059669]"
                          : trackedTicket.status === "IN_PROGRESS"
                            ? "border-[#1D4ED8]/60 bg-[#1D4ED8]/20 text-[#1D4ED8]"
                            : "border-[#EA580C]/60 bg-[#EA580C]/15 text-[#EA580C]"
                      }`}
                    >
                      {trackedTicket.status.replace("_", " ")}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[#64748B]">
                    Updated: {formatDateTimeIST(trackedTicket.updated_at)}
                  </span>
                </div>

                {/* 3-Step Live Progress Indicator */}
                <div className="grid grid-cols-3 gap-2">
                  {steps.map((st) => {
                    const reached = stepIndex >= st.idx;
                    return (
                      <div
                        key={st.label}
                        className={`rounded-lg border px-3 py-2 text-center text-xs font-bold ${
                          reached
                            ? st.idx === 2
                              ? "border-[#059669]/60 bg-[#059669]/15 text-[#059669]"
                              : "border-[#1D4ED8]/60 bg-[#1D4ED8]/15 text-[#0F172A]"
                            : "border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B]"
                        }`}
                      >
                        {st.label}
                      </div>
                    );
                  })}
                </div>

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                    Your Inquiry: {trackedTicket.subject}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[#334155]">
                    {trackedTicket.message}
                  </p>
                </div>

                <div className="rounded-lg border border-[#059669]/40 bg-[#059669]/10 p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#059669]">
                    Official Tournament Desk Response
                  </p>
                  {trackedTicket.admin_reply ? (
                    <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-[#0F172A]">
                      {trackedTicket.admin_reply}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-[#64748B]">
                      Your ticket is queued for review. Official responses from
                      an administrator will appear here automatically.
                    </p>
                  )}
                </div>
              </div>
            );
          })()}
        </section>
      </main>

      <Footer />
    </div>
  );
}

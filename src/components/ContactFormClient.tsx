"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Mail,
  Search,
  Send,
} from "lucide-react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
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

  // Honeypot anti-bot fields
  const [website, setWebsite] = useState("");
  const [companyFax, setCompanyFax] = useState("");

  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [ticket, setTicket] = useState<{
    code: string;
    email: string;
    createdAt: string;
    savedToAccount: boolean;
  } | null>(null);

  // Track Inquiry Progress
  const [lookupCode, setLookupCode] = useState("");
  const [lookupEmail, setLookupEmail] = useState(session?.email || "");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [trackedTicket, setTrackedTicket] = useState<TrackedTicket | null>(null);
  const [trackedSaved, setTrackedSaved] = useState(false);

  const fetchTicketStatus = useCallback(
    async (code: string, targetEmail: string, silent = false) => {
      const cleanCode = code.trim().toUpperCase();
      const cleanEmail = targetEmail.trim();
      if (!cleanCode) return;
      if (!silent) {
        setLookupLoading(true);
        setLookupError(null);
      }
      try {
        const res = await apiFetch(OP_CONTACT_STATUS, {
          method: "POST",
          body: { ticketId: cleanCode, ticketCode: cleanCode, email: cleanEmail },
        });
        const out = await res.json();
        if (!res.ok) {
          if (!silent) {
            setTrackedTicket(null);
            setTrackedSaved(false);
            setLookupError(out.error || "Ticket not found.");
          }
          return;
        }
        setTrackedTicket(out.ticket as TrackedTicket);
        setTrackedSaved(Boolean(out.savedToAccount));
        setLookupError(null);
      } catch {
        if (!silent) setLookupError("Network error. Please retry.");
      } finally {
        if (!silent) setLookupLoading(false);
      }
    },
    []
  );

  // Auto-load ?ticket=TKT-XXXXXX when navigating from Account & Privacy
  useEffect(() => {
    if (typeof window === "undefined") return;
    const param = new URLSearchParams(window.location.search).get("ticket");
    if (param && param.trim().length >= 4) {
      const code = param.trim().toUpperCase();
      setLookupCode(code);
      void fetchTicketStatus(code, session?.email || "", false);
    }
  }, [fetchTicketStatus, session?.email]);

  useRealtimeSync(
    useCallback(() => {
      if (trackedTicket) {
        void fetchTicketStatus(trackedTicket.ticket_code, trackedTicket.email, true);
      }
    }, [trackedTicket, fetchTicketStatus])
  );

  async function handleCopyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await apiFetch(OP_CONTACT_SUBMIT, {
        method: "POST",
        body: {
          name,
          email,
          category,
          subject,
          message,
          turnstileToken,
          website,
          company_fax: companyFax,
        },
      });
      const out = await res.json();
      if (!res.ok) {
        setError(out.error || "Unable to submit message.");
        setTurnstileReset((v) => v + 1);
        return;
      }

      const code = out.ticketId || out.ticketCode;
      notifyLiveUpdate("contact");
      setTicket({
        code,
        email,
        createdAt: out.createdAt,
        savedToAccount: Boolean(out.savedToAccount),
      });
      setLookupCode(code);
      setLookupEmail(email);
      setSubject("");
      setMessage("");
      setTurnstileReset((v) => v + 1);
    } catch {
      setError("Network error. Please retry.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[#F4F6FA] pb-[calc(2rem+env(safe-area-inset-bottom))] text-[#0F172A]">
      <Navbar session={session} tournamentName={tournamentName} />

      <main className="mx-auto max-w-5xl space-y-6 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Contact" },
          ]}
        />

        {/* Send a Message */}
        <section className="broadcast-card p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3.5">
            <div className="flex items-center gap-2">
              <Mail className="h-5 w-5 text-[#1D4ED8]" aria-hidden="true" />
              <h1 className="font-display text-xl font-bold text-[#0F172A]">
                Send a Message
              </h1>
            </div>
            <a
              href="mailto:01fe25bca104@kletech.ac.in"
              className="font-mono text-xs font-semibold text-[#1D4ED8] hover:underline"
            >
              01fe25bca104@kletech.ac.in
            </a>
          </div>

          {ticket ? (
            <div className="space-y-4 rounded-xl border border-[#059669]/45 bg-[#059669]/10 p-5 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-[#059669]" />
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Ticket Created
              </h2>
              <div className="mx-auto inline-flex items-center gap-2 rounded-lg border border-[#059669]/45 bg-[#FFFFFF] px-4 py-2 font-mono text-sm font-bold text-[#059669]">
                <span>{ticket.code}</span>
                <button
                  type="button"
                  onClick={() => void handleCopyCode(ticket.code)}
                  aria-label="Copy Ticket ID"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-[#E2E8F0] text-[#1D4ED8]"
                >
                  {copiedCode ? (
                    <Check className="h-3.5 w-3.5 text-[#059669]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              {ticket.savedToAccount && (
                <p className="text-xs font-semibold text-[#059669]">
                  Saved in{" "}
                  <Link href="/account" className="underline">
                    Account &amp; Privacy
                  </Link>
                </p>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    void fetchTicketStatus(ticket.code, ticket.email, false)
                  }
                  className="broadcast-btn-primary min-h-[44px] text-xs"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>Track Progress</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTicket(null)}
                  className="broadcast-btn-secondary min-h-[44px] text-xs"
                >
                  New Message
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Honeypot */}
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
                <div className="flex items-start gap-2 rounded-xl border border-[#DC2626]/50 bg-[#DC2626]/10 p-3 text-xs text-[#DC2626]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Name *
                  </label>
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name"
                    className="broadcast-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@domain.com"
                    className="broadcast-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="broadcast-input"
                  >
                    <option value="TOURNAMENT_OPS">Tournament Operations</option>
                    <option value="FRANCHISE_AUCTION">Franchise &amp; Auction</option>
                    <option value="SCORING_ISSUE">Live Scoring</option>
                    <option value="MEDIA_BROADCAST">Media &amp; Broadcast</option>
                    <option value="PRIVACY_REQUEST">Privacy Request</option>
                    <option value="GENERAL">General</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Subject *
                  </label>
                  <input
                    required
                    minLength={3}
                    maxLength={180}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Short subject"
                    className="broadcast-input"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                  Message *
                </label>
                <textarea
                  required
                  minLength={10}
                  maxLength={3000}
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Describe your inquiry..."
                  className="broadcast-input"
                />
              </div>

              <TurnstileWidget
                onVerify={setTurnstileToken}
                resetSignal={turnstileReset}
              />

              <button
                type="submit"
                disabled={submitting}
                className="broadcast-btn-primary min-h-[44px] w-full"
              >
                <Send className="h-4 w-4" />
                <span>{submitting ? "Submitting..." : "Send Message"}</span>
              </button>
            </form>
          )}
        </section>

        {/* Track Inquiry Progress */}
        <section className="broadcast-card space-y-4 p-5 sm:p-6">
          <div className="border-b border-[#E2E8F0] pb-3">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              Track Inquiry Progress
            </h2>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void fetchTicketStatus(lookupCode, lookupEmail, false);
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end"
          >
            <div className={session ? "sm:col-span-9" : "sm:col-span-4"}>
              <label
                htmlFor="lookup-ticket"
                className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]"
              >
                Ticket ID
              </label>
              <input
                id="lookup-ticket"
                type="text"
                required
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value.toUpperCase())}
                placeholder="TKT-123ABC"
                className="broadcast-input font-mono uppercase"
              />
            </div>

            {!session && (
              <div className="sm:col-span-5">
                <label
                  htmlFor="lookup-email"
                  className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]"
                >
                  Email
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
            )}

            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={lookupLoading}
                className="broadcast-btn-primary min-h-[44px] w-full"
              >
                <Search className="h-4 w-4" />
                <span>{lookupLoading ? "Checking..." : "Track"}</span>
              </button>
            </div>
          </form>

          {lookupError && (
            <div className="flex items-start gap-2 rounded-xl border border-[#DC2626]/50 bg-[#DC2626]/10 p-3 text-xs text-[#DC2626]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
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
              { label: "Open", idx: 0 },
              { label: "In Progress", idx: 1 },
              { label: "Resolved", idx: 2 },
            ];

            return (
              <div className="space-y-4 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded border border-[#1D4ED8]/45 bg-[#1D4ED8]/15 px-2.5 py-0.5 font-mono text-xs font-bold text-[#1D4ED8]">
                      {trackedTicket.ticket_code}
                    </span>
                    <span
                      className={`rounded-md border px-2.5 py-0.5 text-[11px] font-black uppercase ${
                        trackedTicket.status === "RESOLVED"
                          ? "border-[#059669]/60 bg-[#059669]/15 text-[#059669]"
                          : trackedTicket.status === "IN_PROGRESS"
                            ? "border-[#1D4ED8]/60 bg-[#1D4ED8]/15 text-[#1D4ED8]"
                            : "border-[#EA580C]/60 bg-[#EA580C]/15 text-[#EA580C]"
                      }`}
                    >
                      {trackedTicket.status === "IN_PROGRESS"
                        ? "In Progress"
                        : trackedTicket.status === "RESOLVED"
                          ? "Resolved"
                          : "Open"}
                    </span>
                    {trackedSaved && (
                      <Link
                        href="/account"
                        className="rounded-md border border-[#059669]/40 bg-[#059669]/10 px-2 py-0.5 text-[10px] font-bold text-[#059669] hover:underline"
                      >
                        Saved to Account
                      </Link>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                    {formatDateTimeIST(trackedTicket.updated_at, { short: true })}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {steps.map((st) => {
                    const reached = stepIndex >= st.idx;
                    return (
                      <div
                        key={st.label}
                        className={`rounded-lg border px-2.5 py-2 text-center text-xs font-bold ${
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
                  <p className="text-xs font-bold text-[#0F172A]">
                    {trackedTicket.subject}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-xs text-[#334155]">
                    {trackedTicket.message}
                  </p>
                </div>

                {trackedTicket.admin_reply && (
                  <div className="rounded-lg border border-[#059669]/40 bg-[#059669]/10 p-3">
                    <p className="text-[11px] font-bold uppercase text-[#059669]">
                      Official Reply
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-xs text-[#0F172A]">
                      {trackedTicket.admin_reply}
                    </p>
                  </div>
                )}
              </div>
            );
          })()}
        </section>
      </main>

      <Footer />
    </div>
  );
}

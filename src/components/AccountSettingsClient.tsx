"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  Cookie,
  Copy,
  Gavel,
  Hash,
  Mail,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
  X,
} from "lucide-react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { useCookieConsent } from "@/components/CookieConsent";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { apiFetch, OP_ACCOUNT_DELETE } from "@/lib/client-api";
import { formatDateTimeIST } from "@/lib/date-ist";
import { formatCurrencyINR } from "@/lib/scoring";
import type {
  AuctionPlayerStatus,
  ContactTicketStatus,
  PlayerRegistrationStatus,
  PlayerRole,
  SessionPayload,
} from "@/types";

type DeletionReason =
  | "privacy_concerns"
  | "not_using_platform"
  | "missing_features"
  | "switching_accounts"
  | "other";

const DELETION_REASONS: Array<{ value: DeletionReason; label: string }> = [
  { value: "privacy_concerns", label: "Privacy concerns" },
  { value: "not_using_platform", label: "Not using the platform" },
  { value: "missing_features", label: "Missing features" },
  { value: "switching_accounts", label: "Switching accounts" },
  { value: "other", label: "Other" },
];

export interface UserPlayerReferenceItem {
  id: string;
  referenceId: string;
  name: string;
  role: PlayerRole;
  jerseyNumber: number | null;
  registrationStatus: PlayerRegistrationStatus;
  auctionStatus: AuctionPlayerStatus;
  basePrice: number;
  soldPrice: number;
  teamName: string | null;
  createdAt: string;
}

export interface UserTicketReferenceItem {
  ticketCode: string;
  subject: string;
  category: string;
  status: ContactTicketStatus;
  adminReply: string;
  updatedAt: string;
}

interface AccountSettingsClientProps {
  session: SessionPayload;
  tournamentName: string;
  accountReferenceId: string;
  playerReferences: UserPlayerReferenceItem[];
  ticketReferences: UserTicketReferenceItem[];
}

export function AccountSettingsClient({
  session,
  tournamentName,
  accountReferenceId,
  playerReferences,
  ticketReferences,
}: AccountSettingsClientProps) {
  const router = useRouter();
  const { consent, openPreferences } = useCookieConsent();
  const [copiedRef, setCopiedRef] = useState<string | null>(null);

  async function handleCopyRef(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedRef(value);
      setTimeout(() => setCopiedRef((cur) => (cur === value ? null : cur)), 1800);
    } catch {
      // clipboard unavailable
    }
  }

  const [modalOpen, setModalOpen] = useState(false);
  const [reason, setReason] = useState<DeletionReason | "">("");
  const [notes, setNotes] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !deleting) setModalOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [modalOpen, deleting]);

  const canConfirmDelete =
    reason !== "" && confirmText.trim() === "DELETE" && !deleting;

  async function handleConfirmDelete(e: React.FormEvent) {
    e.preventDefault();
    if (!canConfirmDelete) return;
    setError(null);
    setDeleting(true);

    try {
      const res = await apiFetch(OP_ACCOUNT_DELETE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason,
          notes: notes.trim(),
          confirmation: confirmText.trim(),
        }),
      });
      const out = await res.json();
      if (!res.ok) {
        setError(out.error || "Could not delete account.");
        setDeleting(false);
        return;
      }
      router.push(out.redirectTo || "/login?reason=account_deleted");
      router.refresh();
    } catch {
      setError("Network error while deleting account. Please retry.");
      setDeleting(false);
    }
  }

  return (
    <div className="min-h-screen pb-14">
      <Navbar session={session} tournamentName={tournamentName} />

      <main className="mx-auto max-w-4xl space-y-6 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Account Settings" },
          ]}
        />

        <div>
          <h1 className="font-display text-2xl font-black text-[#0F172A] sm:text-3xl">
            Account &amp; Privacy Settings
          </h1>
          <p className="mt-1 text-xs text-[#64748B]">
            Review your active session details, cookie preferences, and data
            controls.
          </p>
        </div>

        {/* Account Profile Card */}
        <section className="broadcast-card p-6 space-y-4">
          <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] text-[#1D4ED8]">
                <User className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-[#0F172A]">
                  {session.displayName}
                </h2>
                <p className="font-mono text-xs text-[#64748B]">
                  @{session.username} · {session.email}
                </p>
              </div>
            </div>
            <span className="rounded-md border border-[#1D4ED8]/35 bg-[#1D4ED8]/10 px-2.5 py-1 font-mono text-[11px] font-bold uppercase text-[#1D4ED8]">
              {session.role}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                Session Security
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#059669]">
                <ShieldCheck className="h-4 w-4" />
                HTTP-Only Encrypted Session Active
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-3.5">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  Cookie Consent
                </p>
                <p className="mt-1 text-xs font-semibold text-[#0F172A]">
                  Analytics: {consent.analytics ? "Opted In" : "Disabled"}
                </p>
              </div>
              <button
                type="button"
                onClick={openPreferences}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0F172A] transition hover:border-[#1D4ED8]"
              >
                <Cookie className="h-3.5 w-3.5 text-[#1D4ED8]" />
                <span>Manage</span>
              </button>
            </div>
          </div>
        </section>

        {/* Reference IDs & Registration Status Panel */}
        <section className="broadcast-card space-y-5 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#1D4ED8]/30 bg-[#1D4ED8]/10 text-[#1D4ED8]">
                <Hash className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-[#0F172A]">
                  My Reference IDs &amp; Tracking
                </h2>
                <p className="text-xs text-[#64748B]">
                  Your permanent Account ID, Player Auction Registration Reference IDs, and Support Tickets.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link href="/auction/live" className="broadcast-btn-secondary px-3 py-1.5 text-xs">
                <Gavel className="h-3.5 w-3.5 text-[#EA580C]" />
                <span>Live Auction Room</span>
              </Link>
              <Link href="/register-player" className="broadcast-btn-primary px-3 py-1.5 text-xs">
                <UserPlus className="h-3.5 w-3.5" />
                <span>Register for Auction</span>
              </Link>
            </div>
          </div>

          {/* Account Reference ID */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1D4ED8]/30 bg-[#EEF2F7] px-4 py-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                Account Reference ID
              </p>
              <p className="mt-0.5 font-mono text-sm font-black tracking-wider text-[#1D4ED8]">
                {accountReferenceId}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyRef(accountReferenceId)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0F172A] transition hover:border-[#1D4ED8]"
            >
              {copiedRef === accountReferenceId ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#059669]" />
                  <span className="text-[#059669]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#1D4ED8]" />
                  <span>Copy ID</span>
                </>
              )}
            </button>
          </div>

          {/* Player Registration Reference IDs */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-black uppercase tracking-wider text-[#334155]">
              Player Auction Registration Reference IDs ({playerReferences.length})
            </h3>
            {playerReferences.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-5 text-center text-xs text-[#64748B]">
                You have not submitted a Player Auction Registration yet.{" "}
                <Link
                  href="/register-player"
                  className="font-semibold text-[#1D4ED8] hover:underline"
                >
                  Apply now to receive your REG Reference ID.
                </Link>
              </div>
            ) : (
              <div className="space-y-2.5">
                {playerReferences.map((reg) => (
                  <div
                    key={reg.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="rounded-md border border-[#1D4ED8]/35 bg-[#FFFFFF] px-2.5 py-0.5 font-mono text-xs font-black text-[#1D4ED8]">
                          {reg.referenceId}
                        </code>
                        <span className="font-display text-sm font-bold text-[#0F172A]">
                          {reg.name}
                        </span>
                        <span className="rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-bold uppercase text-[#334155]">
                          {reg.role.replace("_", " ")}
                          {reg.jerseyNumber !== null ? ` · #${reg.jerseyNumber}` : ""}
                        </span>
                      </div>
                      <p className="text-xs text-[#64748B]">
                        Approval:{" "}
                        <strong className="text-[#0F172A]">
                          {reg.registrationStatus}
                        </strong>{" "}
                        · Auction:{" "}
                        <strong
                          className={
                            reg.auctionStatus === "SOLD"
                              ? "text-[#059669]"
                              : reg.auctionStatus === "ON_BLOCK"
                                ? "text-[#EA580C]"
                                : "text-[#0F172A]"
                          }
                        >
                          {reg.auctionStatus}
                        </strong>
                        {reg.teamName ? ` (${reg.teamName})` : ""}
                        {reg.soldPrice > 0
                          ? ` · Sold: ${formatCurrencyINR(reg.soldPrice)}`
                          : reg.basePrice > 0
                            ? ` · Base: ${formatCurrencyINR(reg.basePrice)}`
                            : ""}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCopyRef(reg.referenceId)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0F172A] transition hover:border-[#1D4ED8]"
                    >
                      {copiedRef === reg.referenceId ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#059669]" />
                          <span className="text-[#059669]">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-[#1D4ED8]" />
                          <span>Copy Ref ID</span>
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Support Ticket Reference IDs */}
          {ticketReferences.length > 0 && (
            <div className="space-y-2.5 border-t border-[#E2E8F0] pt-4">
              <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-[#334155]">
                <Mail className="h-3.5 w-3.5 text-[#1D4ED8]" />
                Support Ticket Reference IDs ({ticketReferences.length})
              </h3>
              <div className="space-y-2">
                {ticketReferences.map((tk) => (
                  <div
                    key={tk.ticketCode}
                    className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <code className="rounded border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-0.5 font-mono font-bold text-[#1D4ED8]">
                          {tk.ticketCode}
                        </code>
                        <span className="font-bold text-[#0F172A]">
                          {tk.subject}
                        </span>
                        <span className="rounded border border-[#059669]/40 bg-[#059669]/10 px-2 py-0.5 text-[10px] font-bold uppercase text-[#059669]">
                          {tk.status.replace("_", " ")}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyRef(tk.ticketCode)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:border-[#1D4ED8]"
                      >
                        {copiedRef === tk.ticketCode ? (
                          <Check className="h-3 w-3 text-[#059669]" />
                        ) : (
                          <Copy className="h-3 w-3 text-[#1D4ED8]" />
                        )}
                        <span>{copiedRef === tk.ticketCode ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                    {tk.adminReply && (
                      <p className="mt-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-[#334155]">
                        <strong className="text-[#0F172A]">Admin Reply:</strong>{" "}
                        {tk.adminReply}
                      </p>
                    )}
                    <p className="mt-1.5 font-mono text-[10px] text-[#64748B]">
                      Updated {formatDateTimeIST(tk.updatedAt)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Danger Zone: Self-Service Account Deletion */}
        <section className="rounded-xl border border-[#DC2626]/35 bg-[#FFFFFF] p-6 shadow-[0_2px_12px_rgba(15,23,42,0.06)]">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#DC2626]">
                <AlertTriangle className="h-4 w-4" />
                <span>Danger Zone</span>
              </div>
              <h2 className="font-display text-base font-bold text-[#0F172A]">
                Delete Account Permanently
              </h2>
              <p className="max-w-xl text-xs leading-relaxed text-[#64748B]">
                Permanently removes your user profile, authentication credentials,
                and active session cookies. Only an anonymized exit reason (no
                email, name, or user ID) is retained for platform improvement.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setReason("");
                setNotes("");
                setConfirmText("");
                setModalOpen(true);
              }}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#DC2626]/40 bg-[#DC2626] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#B91C1C]"
            >
              <Trash2 className="h-4 w-4" />
              <span>Delete Account</span>
            </button>
          </div>
        </section>
      </main>

      <Footer />

      {/* Confirmation Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/50 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 shadow-[0_20px_50px_rgba(15,23,42,0.2)] sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
              <div>
                <h2
                  id="delete-account-modal-title"
                  className="font-display text-base font-bold text-[#DC2626]"
                >
                  Confirm Permanent Account Deletion
                </h2>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  This action cannot be undone. Tell us why you are leaving.
                </p>
              </div>
              <button
                type="button"
                disabled={deleting}
                aria-label="Close delete account dialog"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-[#E2E8F0] p-1.5 text-[#64748B] hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDelete} className="mt-4 space-y-4">
              {error && (
                <div className="flex items-start gap-2 rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/10 p-3 text-xs text-[#DC2626]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <fieldset className="space-y-2">
                <legend className="text-xs font-bold uppercase tracking-wider text-[#334155]">
                  Reason for leaving *
                </legend>
                <div className="space-y-1.5">
                  {DELETION_REASONS.map((item) => (
                    <label
                      key={item.value}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
                        reason === item.value
                          ? "border-[#DC2626] bg-[#DC2626]/5 text-[#0F172A]"
                          : "border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:border-[#94A3B8]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="deletion-reason"
                        value={item.value}
                        checked={reason === item.value}
                        onChange={() => setReason(item.value)}
                        className="h-3.5 w-3.5 accent-[#DC2626]"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#334155]">
                  Additional feedback (optional, stored anonymously)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Share optional feedback (do not include personal info)..."
                  className="broadcast-input text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#334155]">
                  Type <span className="font-mono text-[#DC2626]">DELETE</span> to
                  confirm *
                </label>
                <input
                  type="text"
                  required
                  autoComplete="off"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="broadcast-input font-mono text-sm uppercase tracking-wider"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#E2E8F0] pt-4">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#EEF2F7]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!canConfirmDelete}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#B91C1C] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{deleting ? "Deleting..." : "Permanently Delete"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

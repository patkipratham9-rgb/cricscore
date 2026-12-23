"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Gavel,
  ImagePlus,
  Loader2,
  Search,
  Trash2,
  Trophy,
  Upload,
  UserPlus,
  XCircle,
} from "lucide-react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Footer } from "@/components/Footer";
import { LegalAgeConsentFields } from "@/components/LegalAgeConsentFields";
import { Navbar } from "@/components/Navbar";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { notifyLiveUpdate, useRealtimeSync } from "@/hooks/useRealtimeSync";
import {
  apiFetch,
  OP_REGISTER_PLAYER,
  OP_REGISTER_PLAYER_STATUS,
  OP_UPLOAD_PLAYER_PHOTO,
} from "@/lib/client-api";
import { calculateExactAge } from "@/lib/compliance";
import { formatCurrencyINR } from "@/lib/scoring";
import type {
  AuctionPlayerStatus,
  PlayerRegistrationStatus,
  PlayerRole,
  SessionPayload,
} from "@/types";

export interface ExistingPlayerRegistration {
  registrationId: string;
  referenceId: string;
  name: string;
  role: PlayerRole;
  photoUrl: string;
  registrationStatus: PlayerRegistrationStatus;
  auctionStatus: AuctionPlayerStatus;
  basePrice: number;
  soldPrice: number;
  contact: string;
  teamName?: string | null;
}

interface PlayerStatusResult {
  reference_id: string;
  name: string;
  photo_url: string;
  role: PlayerRole;
  jersey_number: number | null;
  batting_style: string;
  bowling_style: string;
  registration_status: PlayerRegistrationStatus;
  auction_status: AuctionPlayerStatus;
  base_price: number;
  sold_price: number;
  bid_count: number;
  team: {
    name: string;
    short_code: string;
    logo_url?: string;
    primary_color: string;
  } | null;
  current_highest_bid: number | null;
  leading_team: {
    name: string;
    short_code: string;
    logo_url?: string;
    primary_color: string;
  } | null;
  created_at: string;
  updated_at: string;
}

interface RegisterPlayerClientProps {
  session: SessionPayload | null;
  tournamentName: string;
  initialExistingRegistration: ExistingPlayerRegistration | null;
}

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const ROLE_OPTIONS: Array<{ value: PlayerRole; label: string }> = [
  { value: "BATTER", label: "Batsman" },
  { value: "BOWLER", label: "Bowler" },
  { value: "ALL_ROUNDER", label: "All-Rounder" },
  { value: "WICKET_KEEPER", label: "Wicket-Keeper" },
];

const BATTING_STYLES = ["Right-Hand Bat", "Left-Hand Bat"];

const BOWLING_STYLES = [
  "None",
  "Right-Arm Fast",
  "Right-Arm Fast Medium",
  "Right-Arm Medium",
  "Right-Arm Offbreak",
  "Right-Arm Legbreak",
  "Left-Arm Fast",
  "Left-Arm Fast Medium",
  "Left-Arm Orthodox",
  "Left-Arm Wrist Spin",
];

export function RegisterPlayerClient({
  session,
  tournamentName,
  initialExistingRegistration,
}: RegisterPlayerClientProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [existingReg, setExistingReg] = useState<ExistingPlayerRegistration | null>(
    initialExistingRegistration
  );
  const [copiedRef, setCopiedRef] = useState(false);

  // Registration form fields
  const [name, setName] = useState(
    session?.role === "USER" ? session.displayName : ""
  );
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [age, setAge] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [contactEmail, setContactEmail] = useState(session?.email || "");
  const [jerseyNumber, setJerseyNumber] = useState("");
  const [nationality, setNationality] = useState("India");
  const [role, setRole] = useState<PlayerRole>("BATTER");
  const [battingStyle, setBattingStyle] = useState("Right-Hand Bat");
  const [bowlingStyle, setBowlingStyle] = useState("None");
  const [statsSummary, setStatsSummary] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [guardianConsent, setGuardianConsent] = useState(false);
  const [guardianEmail, setGuardianEmail] = useState("");

  // Photo upload
  const [photoUrl, setPhotoUrl] = useState("");
  const [photoUploading, setPhotoUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Anti-bot
  const [website, setWebsite] = useState("");
  const [companyFax, setCompanyFax] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Status Tracker
  const [pageView, setPageView] = useState<"register" | "status">("register");
  const [lookupRef, setLookupRef] = useState(
    initialExistingRegistration?.referenceId || ""
  );
  const [lookupContact, setLookupContact] = useState(
    initialExistingRegistration?.contact || ""
  );
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [trackedPlayer, setTrackedPlayer] = useState<PlayerStatusResult | null>(null);

  const fetchPlayerStatus = useCallback(
    async (refValue: string, contactValue: string, silent = false) => {
      if (!refValue.trim() || !contactValue.trim()) return;
      if (!silent) {
        setLookupBusy(true);
        setLookupError(null);
      }
      try {
        const res = await apiFetch(OP_REGISTER_PLAYER_STATUS, {
          method: "POST",
          body: {
            referenceId: refValue.trim(),
            contact: contactValue.trim(),
          },
        });
        const out = await res.json();
        if (!res.ok) {
          if (!silent) {
            setTrackedPlayer(null);
            setLookupError(out.error || "Registration not found.");
          }
          return;
        }
        setTrackedPlayer(out.status as PlayerStatusResult);
      } catch {
        if (!silent) setLookupError("Network error. Please retry.");
      } finally {
        if (!silent) setLookupBusy(false);
      }
    },
    []
  );

  const refreshTrackedStatus = useCallback(() => {
    if (trackedPlayer && lookupRef && lookupContact) {
      void fetchPlayerStatus(lookupRef, lookupContact, true);
    }
  }, [trackedPlayer, lookupRef, lookupContact, fetchPlayerStatus]);

  const realtimeStatus = useRealtimeSync(refreshTrackedStatus);

  async function handleCopyReference(refId: string) {
    try {
      await navigator.clipboard.writeText(refId);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  }

  async function processPhotoFile(file: File) {
    setPhotoError(null);
    if (!ALLOWED_TYPES.has(file.type)) {
      setPhotoError("JPG, PNG, or WebP only.");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError("Max file size is 5 MB.");
      return;
    }

    setPhotoUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiFetch(OP_UPLOAD_PLAYER_PHOTO, {
        method: "POST",
        body: formData,
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Upload failed.");
      setPhotoUrl(out.photoUrl);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setPhotoUploading(false);
    }
  }

  const parsedAgeNum = age.trim() && !Number.isNaN(Number(age)) ? Number(age) : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const parsedJersey = jerseyNumber.trim() ? Number(jerseyNumber) : null;
      const res = await apiFetch(OP_REGISTER_PLAYER, {
        method: "POST",
        body: {
          name,
          age: parsedAgeNum,
          date_of_birth: dateOfBirth || null,
          contact_phone: contactPhone,
          contact_email: contactEmail,
          jersey_number:
            parsedJersey !== null && !Number.isNaN(parsedJersey)
              ? parsedJersey
              : null,
          role,
          nationality,
          batting_style: battingStyle,
          bowling_style: bowlingStyle,
          stats_summary: statsSummary,
          photo_url: photoUrl,
          acceptedTerms,
          guardianConsent,
          guardianEmail: guardianEmail.trim() || undefined,
          turnstileToken,
          website,
          company_fax: companyFax,
        },
      });

      const out = await res.json();
      if (res.status === 409 && out.existingRegistration) {
        const existing = out.existingRegistration as ExistingPlayerRegistration;
        setExistingReg(existing);
        setLookupRef(existing.referenceId);
        setLookupContact(existing.contact);
        setError(null);
        return;
      }

      if (!res.ok) {
        setError(out.error || "Registration failed.");
        setTurnstileReset((v) => v + 1);
        return;
      }

      notifyLiveUpdate("players");
      const created = out.existingRegistration as ExistingPlayerRegistration;
      setExistingReg(created);
      setLookupRef(created.referenceId);
      setLookupContact(created.contact);
    } catch {
      setError("Network error. Please retry.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[#F4F6FA] pb-[calc(2rem+env(safe-area-inset-bottom))] text-[#0F172A]">
      <Navbar
        session={session}
        realtimeStatus={realtimeStatus}
        tournamentName={tournamentName}
      />

      <main className="mx-auto max-w-6xl space-y-5 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Auction Registration" },
          ]}
        />

        {/* Compact Header + Mode Switcher */}
        <section className="broadcast-card flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0F172A]">
              Player Auction Registration
            </h1>
            <p className="mt-0.5 text-xs text-[#64748B]">{tournamentName}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-1">
              <button
                type="button"
                onClick={() => setPageView("register")}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-bold transition ${
                  pageView === "register"
                    ? "bg-[#1D4ED8] text-white shadow-glow"
                    : "text-[#334155] hover:text-[#0F172A]"
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{existingReg ? "My Entry" : "Register"}</span>
              </button>
              <button
                type="button"
                onClick={() => setPageView("status")}
                className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-bold transition ${
                  pageView === "status"
                    ? "bg-[#1D4ED8] text-white shadow-glow"
                    : "text-[#334155] hover:text-[#0F172A]"
                }`}
              >
                <Search className="h-3.5 w-3.5" />
                <span>Status</span>
              </button>
            </div>
            <Link href="/dashboard" className="broadcast-btn-secondary text-xs">
              Hub
            </Link>
          </div>
        </section>

        {pageView === "status" ? (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void fetchPlayerStatus(lookupRef, lookupContact, false);
              }}
              className="broadcast-card space-y-4 p-5 lg:col-span-5"
            >
              <h2 className="border-b border-[#E2E8F0] pb-2.5 font-display text-sm font-bold text-[#0F172A]">
                Track Status
              </h2>

              {lookupError && (
                <div className="flex items-start gap-2 rounded-xl border border-[#DC2626]/60 bg-[#DC2626]/10 p-3 text-xs text-[#DC2626]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{lookupError}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                  Reference ID
                </label>
                <input
                  required
                  value={lookupRef}
                  onChange={(e) => setLookupRef(e.target.value)}
                  placeholder="REG-XXXXXXXX"
                  className="broadcast-input font-mono uppercase"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                  Email or Phone
                </label>
                <input
                  required
                  value={lookupContact}
                  onChange={(e) => setLookupContact(e.target.value)}
                  placeholder="Email or phone"
                  className="broadcast-input"
                />
              </div>

              <button
                type="submit"
                disabled={lookupBusy}
                className="broadcast-btn-primary w-full"
              >
                {lookupBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
                <span>{lookupBusy ? "Checking..." : "Check Status"}</span>
              </button>
            </form>

            <div className="broadcast-card p-5 lg:col-span-7">
              {!trackedPlayer ? (
                <div className="flex h-full min-h-[210px] flex-col items-center justify-center rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-6 text-center">
                  <Search className="h-6 w-6 text-[#64748B]" />
                  <p className="mt-2 text-sm font-bold text-[#0F172A]">
                    Enter Reference ID &amp; Contact
                  </p>
                </div>
              ) : (() => {
                const isRejected = trackedPlayer.registration_status === "REJECTED";
                const isApproved = trackedPlayer.registration_status === "APPROVED";
                const isOnBlock = trackedPlayer.auction_status === "ON_BLOCK";
                const isSold = trackedPlayer.auction_status === "SOLD";
                const isUnsold = trackedPlayer.auction_status === "UNSOLD";
                const stageIndex = isRejected
                  ? 1
                  : isSold || isUnsold
                    ? 4
                    : isOnBlock
                      ? 3
                      : isApproved
                        ? 2
                        : 1;

                return (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
                      <div className="flex items-center gap-3.5">
                        <PlayerAvatar
                          name={trackedPlayer.name}
                          photoUrl={trackedPlayer.photo_url}
                          size="lg"
                          accentColor={
                            isSold
                              ? "#059669"
                              : isRejected
                                ? "#DC2626"
                                : isOnBlock
                                  ? "#EA580C"
                                  : "#1D4ED8"
                          }
                        />
                        <div>
                          <p className="font-mono text-xs font-bold text-[#1D4ED8]">
                            {trackedPlayer.reference_id}
                          </p>
                          <h3 className="font-display text-lg font-bold text-[#0F172A]">
                            {trackedPlayer.name}
                          </h3>
                          <p className="text-xs text-[#64748B]">
                            {trackedPlayer.role.replace("_", " ")}
                            {trackedPlayer.jersey_number !== null
                              ? ` · #${trackedPlayer.jersey_number}`
                              : ""}{" "}
                            · {trackedPlayer.batting_style}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-black uppercase ${
                          isSold
                            ? "border-[#059669]/60 bg-[#059669]/15 text-[#059669]"
                            : isRejected
                              ? "border-[#DC2626]/60 bg-[#DC2626]/15 text-[#DC2626]"
                              : isOnBlock
                                ? "border-[#EA580C]/60 bg-[#EA580C]/15 text-[#EA580C]"
                                : isApproved
                                  ? "border-[#1D4ED8]/60 bg-[#1D4ED8]/15 text-[#1D4ED8]"
                                  : "border-[#EA580C]/50 bg-[#EA580C]/10 text-[#EA580C]"
                        }`}
                      >
                        {isSold ? (
                          <Trophy className="h-3.5 w-3.5" />
                        ) : isRejected ? (
                          <XCircle className="h-3.5 w-3.5" />
                        ) : isOnBlock ? (
                          <Gavel className="h-3.5 w-3.5" />
                        ) : isApproved ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <Clock className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {isSold
                            ? "SOLD"
                            : isRejected
                              ? "REJECTED"
                              : isOnBlock
                                ? "ON BLOCK"
                                : isUnsold
                                  ? "UNSOLD"
                                  : isApproved
                                    ? "APPROVED"
                                    : "PENDING"}
                        </span>
                      </span>
                    </div>

                    {!isRejected && (
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {[
                          { step: 1, label: "Submitted" },
                          { step: 2, label: "Approved" },
                          { step: 3, label: "On Block" },
                          { step: 4, label: isUnsold ? "Unsold" : "Sold" },
                        ].map((s) => {
                          const done = stageIndex >= s.step;
                          const current = stageIndex === s.step;
                          return (
                            <div
                              key={s.step}
                              className={`rounded-lg border px-2.5 py-2 text-center text-xs font-bold ${
                                current
                                  ? "border-[#1D4ED8] bg-[#1D4ED8]/15 text-[#0F172A]"
                                  : done
                                    ? "border-[#059669]/50 bg-[#059669]/10 text-[#059669]"
                                    : "border-[#E2E8F0] bg-[#EEF2F7] text-[#64748B]"
                              }`}
                            >
                              {s.label}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-3.5">
                        <p className="text-[10px] font-bold uppercase text-[#64748B]">
                          Base Price
                        </p>
                        <p className="mt-1 font-mono text-base font-extrabold text-[#0F172A] tabular-nums">
                          {trackedPlayer.base_price > 0
                            ? formatCurrencyINR(trackedPlayer.base_price)
                            : "Pending"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-3.5">
                        <p className="text-[10px] font-bold uppercase text-[#64748B]">
                          {isSold ? "Sold Price" : isOnBlock ? "Live Bid" : "Pool"}
                        </p>
                        <p className="mt-1 font-mono text-base font-extrabold text-[#059669] tabular-nums">
                          {isSold
                            ? formatCurrencyINR(trackedPlayer.sold_price)
                            : isOnBlock
                              ? formatCurrencyINR(
                                  trackedPlayer.current_highest_bid ||
                                    trackedPlayer.base_price
                                )
                              : trackedPlayer.auction_status}
                        </p>
                      </div>
                    </div>

                    {isSold && trackedPlayer.team && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#059669]/50 bg-[#059669]/10 p-3.5">
                        <div className="flex items-center gap-3">
                          <TeamLogo
                            name={trackedPlayer.team.name}
                            shortCode={trackedPlayer.team.short_code}
                            logoUrl={trackedPlayer.team.logo_url}
                            primaryColor={trackedPlayer.team.primary_color}
                            size="sm"
                          />
                          <p className="font-display text-sm font-bold text-[#0F172A]">
                            {trackedPlayer.team.name} ({trackedPlayer.team.short_code})
                          </p>
                        </div>
                        <span className="font-mono text-sm font-black text-[#059669] tabular-nums">
                          {formatCurrencyINR(trackedPlayer.sold_price)}
                        </span>
                      </div>
                    )}

                    {isOnBlock && trackedPlayer.leading_team && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#EA580C]/50 bg-[#EA580C]/10 p-3.5">
                        <div className="flex items-center gap-3">
                          <TeamLogo
                            name={trackedPlayer.leading_team.name}
                            shortCode={trackedPlayer.leading_team.short_code}
                            logoUrl={trackedPlayer.leading_team.logo_url}
                            primaryColor={trackedPlayer.leading_team.primary_color}
                            size="sm"
                          />
                          <p className="font-display text-sm font-bold text-[#0F172A]">
                            Leading: {trackedPlayer.leading_team.name}
                          </p>
                        </div>
                        <Link href="/auction/live" className="broadcast-btn-secondary text-xs">
                          Watch Live
                        </Link>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </section>
        ) : existingReg ? (
          /* Existing Active Registration Card (Enforces 1 Active Registration per User) */
          <section className="broadcast-card p-6">
            <div className="flex flex-col items-start justify-between gap-5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-4">
                <PlayerAvatar
                  name={existingReg.name}
                  photoUrl={existingReg.photoUrl}
                  size="xl"
                  accentColor={
                    existingReg.auctionStatus === "SOLD" ? "#059669" : "#1D4ED8"
                  }
                />
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#059669]/50 bg-[#059669]/10 px-2.5 py-0.5 text-[11px] font-bold uppercase text-[#059669]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Active Registration
                    </span>
                    <span className="rounded-md border border-[#E2E8F0] bg-[#EEF2F7] px-2 py-0.5 font-mono text-[11px] font-bold text-[#334155]">
                      {existingReg.registrationStatus} · {existingReg.auctionStatus}
                    </span>
                  </div>
                  <h2 className="font-display text-xl font-bold text-[#0F172A]">
                    {existingReg.name}
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    {existingReg.role.replace("_", " ")}
                    {existingReg.basePrice > 0
                      ? ` · Base ${formatCurrencyINR(existingReg.basePrice)}`
                      : ""}
                    {existingReg.soldPrice > 0
                      ? ` · Sold ${formatCurrencyINR(existingReg.soldPrice)}`
                      : ""}
                    {existingReg.teamName ? ` · ${existingReg.teamName}` : ""}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-xl border border-[#1D4ED8]/35 bg-[#EEF2F7] px-4 py-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                    Reference ID
                  </p>
                  <p className="font-mono text-base font-black text-[#1D4ED8]">
                    {existingReg.referenceId}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyReference(existingReg.referenceId)}
                  aria-label="Copy Reference ID"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#1D4ED8] transition hover:border-[#1D4ED8]"
                >
                  {copiedRef ? (
                    <Check className="h-4 w-4 text-[#059669]" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[#E2E8F0] pt-4">
              <button
                type="button"
                onClick={() => {
                  setLookupRef(existingReg.referenceId);
                  setLookupContact(existingReg.contact);
                  setPageView("status");
                  void fetchPlayerStatus(
                    existingReg.referenceId,
                    existingReg.contact,
                    false
                  );
                }}
                className="broadcast-btn-primary text-xs"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Track Status</span>
              </button>
              <Link href="/auction/live" className="broadcast-btn-secondary text-xs">
                <Gavel className="h-3.5 w-3.5 text-[#EA580C]" />
                <span>Live Auction</span>
              </Link>
              <Link href="/account" className="broadcast-btn-secondary text-xs">
                User Panel
              </Link>
            </div>
          </section>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleSubmit}
              className="broadcast-card space-y-4 p-5 sm:p-6 lg:col-span-8"
            >
              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-[#DC2626]/60 bg-[#DC2626]/10 p-3 text-xs text-[#DC2626]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Anti-bot honeypot inputs */}
              <div className="hidden" aria-hidden="true">
                <input
                  tabIndex={-1}
                  autoComplete="off"
                  name="website"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
                <input
                  tabIndex={-1}
                  autoComplete="off"
                  name="company_fax"
                  value={companyFax}
                  onChange={(e) => setCompanyFax(e.target.value)}
                />
              </div>

              {/* Photo Uploader */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void processPhotoFile(file);
                }}
                className={`flex flex-col items-center justify-between gap-3 rounded-xl border-2 border-dashed p-3.5 transition sm:flex-row ${
                  dragActive
                    ? "border-[#1D4ED8] bg-[#1D4ED8]/10"
                    : "border-[#E2E8F0] bg-[#EEF2F7]"
                }`}
              >
                <div className="flex items-center gap-3.5">
                  <PlayerAvatar
                    name={name || "Player"}
                    photoUrl={photoUrl}
                    size="md"
                    accentColor="#1D4ED8"
                  />
                  <div>
                    <p className="text-xs font-bold text-[#0F172A]">
                      {photoUploading
                        ? "Uploading..."
                        : photoUrl
                          ? "Photo ready"
                          : "Player Headshot"}
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      JPG, PNG, WebP · Max 5 MB
                    </p>
                    {photoError && (
                      <p className="text-xs font-semibold text-[#DC2626]">
                        {photoError}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void processPhotoFile(file);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={photoUploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="broadcast-btn-secondary py-2 text-xs"
                  >
                    {photoUploading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    <span>{photoUrl ? "Change" : "Upload"}</span>
                  </button>
                  {photoUrl && (
                    <button
                      type="button"
                      onClick={() => setPhotoUrl("")}
                      className="broadcast-btn-danger px-2.5 py-2 text-xs"
                      aria-label="Remove photo"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Personal & Contact */}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Full Name *
                  </label>
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name"
                    className="broadcast-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Nationality
                  </label>
                  <input
                    value={nationality}
                    onChange={(e) => setNationality(e.target.value)}
                    placeholder="India"
                    className="broadcast-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    value={dateOfBirth}
                    onChange={(e) => {
                      setDateOfBirth(e.target.value);
                      const years = calculateExactAge(e.target.value, null);
                      if (years !== null && years >= 10 && years <= 75) {
                        setAge(String(years));
                      }
                    }}
                    className="broadcast-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Age
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={75}
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    placeholder="22"
                    className="broadcast-input font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Jersey #
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={jerseyNumber}
                    onChange={(e) => setJerseyNumber(e.target.value)}
                    placeholder="18"
                    className="broadcast-input font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Phone *
                  </label>
                  <input
                    type="tel"
                    required
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+91 98200 12345"
                    className="broadcast-input font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="player@domain.com"
                    className="broadcast-input"
                  />
                </div>
              </div>

              {/* Role & Styles */}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Role *
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as PlayerRole)}
                    className="broadcast-input"
                  >
                    {ROLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Batting *
                  </label>
                  <select
                    value={battingStyle}
                    onChange={(e) => setBattingStyle(e.target.value)}
                    className="broadcast-input"
                  >
                    {BATTING_STYLES.map((style) => (
                      <option key={style} value={style}>
                        {style}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Bowling *
                  </label>
                  <select
                    value={bowlingStyle}
                    onChange={(e) => setBowlingStyle(e.target.value)}
                    className="broadcast-input"
                  >
                    {BOWLING_STYLES.map((style) => (
                      <option key={style} value={style}>
                        {style}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Career Stats */}
              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                  Stats &amp; Bio *
                </label>
                <textarea
                  required
                  minLength={10}
                  maxLength={800}
                  rows={3}
                  value={statsSummary}
                  onChange={(e) => setStatsSummary(e.target.value)}
                  placeholder="Recent runs, wickets, club experience..."
                  className="broadcast-input"
                />
              </div>

              <LegalAgeConsentFields
                dateOfBirth={dateOfBirth}
                age={parsedAgeNum}
                acceptedTerms={acceptedTerms}
                onAcceptedTermsChange={setAcceptedTerms}
                guardianConsent={guardianConsent}
                onGuardianConsentChange={setGuardianConsent}
                guardianEmail={guardianEmail}
                onGuardianEmailChange={setGuardianEmail}
              />

              <TurnstileWidget
                onVerify={setTurnstileToken}
                resetSignal={turnstileReset}
              />

              <button
                type="submit"
                disabled={submitting || photoUploading}
                className="broadcast-btn-primary w-full py-3"
              >
                <UserPlus className="h-4 w-4" />
                <span>{submitting ? "Submitting..." : "Submit Registration"}</span>
              </button>
            </form>

            {/* Right Column: Live Stage Card Preview */}
            <aside className="lg:col-span-4">
              <div className="broadcast-card space-y-3.5 p-5">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2.5">
                  <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                    Stage Card Preview
                  </h2>
                  <ImagePlus className="h-4 w-4 text-[#1D4ED8]" />
                </div>

                <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-4">
                  <div className="flex items-center gap-3">
                    <PlayerAvatar
                      name={name || "Player"}
                      photoUrl={photoUrl}
                      size="lg"
                      accentColor="#EA580C"
                    />
                    <div className="min-w-0">
                      <span className="inline-block rounded border border-[#1D4ED8]/50 bg-[#1D4ED8]/15 px-2 py-0.5 text-[10px] font-bold uppercase text-[#1D4ED8]">
                        {ROLE_OPTIONS.find((r) => r.value === role)?.label}
                      </span>
                      <p className="mt-1 truncate font-display text-base font-bold text-[#0F172A]">
                        {name.trim() || "Player Name"}
                      </p>
                      <p className="text-xs text-[#64748B]">
                        {nationality || "India"}
                        {age ? ` · ${age}y` : ""}
                        {jerseyNumber ? ` · #${jerseyNumber}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 border-t border-[#E2E8F0] pt-3 text-[11px]">
                    <div className="rounded-lg bg-[#FFFFFF] p-2">
                      <span className="block text-[10px] uppercase text-[#64748B]">
                        Batting
                      </span>
                      <span className="font-semibold text-[#0F172A]">
                        {battingStyle}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#FFFFFF] p-2">
                      <span className="block text-[10px] uppercase text-[#64748B]">
                        Bowling
                      </span>
                      <span className="font-semibold text-[#0F172A]">
                        {bowlingStyle}
                      </span>
                    </div>
                  </div>

                  {statsSummary.trim() && (
                    <p className="text-xs leading-relaxed text-[#64748B]">
                      {statsSummary.trim()}
                    </p>
                  )}
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}

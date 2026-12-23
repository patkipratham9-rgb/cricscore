"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Gavel,
  ImagePlus,
  Loader2,
  Search,
  ShieldCheck,
  Trash2,
  Trophy,
  Upload,
  UserPlus,
  XCircle,
} from "lucide-react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { DataUsageDisclosure } from "@/components/DataUsageDisclosure";
import { Footer } from "@/components/Footer";
import { LegalAgeConsentFields } from "@/components/LegalAgeConsentFields";
import { Navbar } from "@/components/Navbar";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
import { TurnstileWidget } from "@/components/TurnstileWidget";
import { validateComplianceSubmission } from "@/lib/compliance";
import { notifyLiveUpdate, useRealtimeSync } from "@/hooks/useRealtimeSync";
import {
  apiFetch,
  OP_REGISTER_PLAYER,
  OP_REGISTER_PLAYER_STATUS,
  OP_UPLOAD_PLAYER_PHOTO,
} from "@/lib/client-api";
import { formatCurrencyINR } from "@/lib/scoring";
import type {
  AuctionPlayerStatus,
  PlayerRegistrationStatus,
  PlayerRole,
  SessionPayload,
} from "@/types";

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
}

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const ROLE_OPTIONS: Array<{ value: PlayerRole; label: string }> = [
  { value: "BATTER", label: "Batsman" },
  { value: "BOWLER", label: "Bowler" },
  { value: "ALL_ROUNDER", label: "All-Rounder" },
  { value: "WICKET_KEEPER", label: "Wicket-Keeper" },
];

const BATTING_STYLES = [
  "Right-Hand Bat",
  "Left-Hand Bat",
];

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

function computeAge(dob: string): string {
  if (!dob) return "";
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age >= 10 && age <= 75 ? String(age) : "";
}

export function RegisterPlayerClient({
  session,
  tournamentName,
}: RegisterPlayerClientProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  // Photo upload state
  const [photoUrl, setPhotoUrl] = useState("");
  const [photoUploading, setPhotoUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Anti-bot fields
  const [website, setWebsite] = useState("");
  const [companyFax, setCompanyFax] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{
    registrationId: string;
    name: string;
    role: string;
    photoUrl: string;
    contact: string;
  } | null>(null);

  // Player Status Tracker state
  const [pageView, setPageView] = useState<"register" | "status">("register");
  const [lookupRef, setLookupRef] = useState("");
  const [lookupContact, setLookupContact] = useState("");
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
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            referenceId: refValue.trim(),
            contact: contactValue.trim(),
          }),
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
        if (!silent) {
          setLookupError("Network error while checking status. Please retry.");
        }
      } finally {
        if (!silent) setLookupBusy(false);
      }
    },
    []
  );

  // Live auto-refresh tracked player status when Admin approves or Auction runs
  const refreshTrackedStatus = useCallback(() => {
    if (trackedPlayer && lookupRef && lookupContact) {
      void fetchPlayerStatus(lookupRef, lookupContact, true);
    }
  }, [trackedPlayer, lookupRef, lookupContact, fetchPlayerStatus]);

  const realtimeStatus = useRealtimeSync(refreshTrackedStatus);

  async function handleStatusSubmit(e: React.FormEvent) {
    e.preventDefault();
    await fetchPlayerStatus(lookupRef, lookupContact, false);
  }

  async function processPhotoFile(file: File) {
    setPhotoError(null);

    if (!ALLOWED_TYPES.has(file.type)) {
      setPhotoError("Only JPG, PNG, and WebP images are accepted.");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoError("Image file exceeds the 5 MB limit. Choose a smaller photo.");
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
      if (!res.ok) {
        throw new Error(out.error || "Photo upload failed.");
      }
      setPhotoUrl(out.photoUrl);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "Photo upload failed.");
    } finally {
      setPhotoUploading(false);
    }
  }

  function handleFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      void processPhotoFile(file);
    }
    e.target.value = "";
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processPhotoFile(file);
    }
  }

  const parsedAgeNum = age.trim() && !Number.isNaN(Number(age)) ? Number(age) : null;
  const playerCompliance = validateComplianceSubmission({
    acceptedTerms,
    dateOfBirth,
    age: parsedAgeNum,
    guardianConsent,
    guardianEmail,
    requireAgeOrDob: true,
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!playerCompliance.ok) {
      setError(playerCompliance.error);
      return;
    }

    if (!turnstileToken) {
      setError("Please complete the human verification check before submitting.");
      return;
    }

    setSubmitting(true);
    try {
      const parsedAge = age.trim() ? Number(age) : null;
      const parsedJersey = jerseyNumber.trim() ? Number(jerseyNumber) : null;

      const res = await apiFetch(OP_REGISTER_PLAYER, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          age: parsedAge && !Number.isNaN(parsedAge) ? parsedAge : null,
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
        }),
      });

      const out = await res.json();
      if (!res.ok) {
        setError(out.error || "Registration submission failed.");
        setTurnstileReset((v) => v + 1);
        return;
      }

      notifyLiveUpdate("players");
      setSubmitted({
        registrationId: out.registrationId,
        name: out.player.name,
        role: out.player.role,
        photoUrl: out.player.photo_url || "",
        contact: contactEmail || contactPhone,
      });
      setLookupRef(`REG-${out.registrationId}`);
      setLookupContact(contactEmail || contactPhone);
    } catch {
      setError("Network error while submitting registration. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function resetForAnotherRegistration() {
    setSubmitted(null);
    setName("");
    setDateOfBirth("");
    setAge("");
    setContactPhone("");
    setContactEmail("");
    setJerseyNumber("");
    setNationality("India");
    setRole("BATTER");
    setBattingStyle("Right-Hand Bat");
    setBowlingStyle("None");
    setStatsSummary("");
    setPhotoUrl("");
    setPhotoError(null);
    setError(null);
    setTurnstileReset((v) => v + 1);
  }

  return (
    <div className="min-h-screen bg-[#F4F6FA] text-[#0F172A]">
      <Navbar
        session={session}
        realtimeStatus={realtimeStatus}
        tournamentName={tournamentName}
      />

      <main className="mx-auto max-w-6xl space-y-6 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Player Auction Registration" },
          ]}
        />

        {/* Header + Mode Switcher */}
        <section className="broadcast-card space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#EA580C]/60 bg-[#EA580C]/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#EA580C]">
                <Gavel className="h-3.5 w-3.5" />
                Official Auction Pool Entry
              </span>
              <h1 className="mt-2.5 font-display text-2xl font-bold text-[#0F172A] sm:text-3xl">
                Player Auction Registration
              </h1>
              <p className="mt-1.5 max-w-2xl text-sm text-[#64748B]">
                Submit your player profile to enter the {tournamentName} auction
                pool, or track your live approval and auction status using your
                Reference ID.
              </p>
            </div>
            <Link href="/dashboard" className="broadcast-btn-secondary text-xs">
              Back to Broadcast Hub
            </Link>
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-1 sm:max-w-md">
            <button
              type="button"
              onClick={() => setPageView("register")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition ${
                pageView === "register"
                  ? "bg-[#1D4ED8] text-white shadow-glow"
                  : "text-[#334155] hover:bg-[#EEF2F7] hover:text-[#0F172A]"
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>New Registration</span>
            </button>
            <button
              type="button"
              onClick={() => setPageView("status")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition ${
                pageView === "status"
                  ? "bg-[#1D4ED8] text-white shadow-glow"
                  : "text-[#334155] hover:bg-[#EEF2F7] hover:text-[#0F172A]"
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              <span>Check Status</span>
            </button>
          </div>
        </section>

        {pageView === "status" ? (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Lookup Form */}
            <form
              onSubmit={handleStatusSubmit}
              className="broadcast-card space-y-4 p-6 lg:col-span-5"
            >
              <div className="border-b border-[#E2E8F0] pb-3">
                <h2 className="font-display text-base font-bold text-[#0F172A]">
                  Track Registration &amp; Auction Status
                </h2>
                <p className="mt-1 text-xs text-[#64748B]">
                  Enter your Reference ID and the email or phone number you used
                  during registration.
                </p>
              </div>

              {lookupError && (
                <div className="flex items-start gap-2 rounded-xl border border-[#DC2626]/60 bg-[#DC2626]/15 p-3 text-xs text-[#DC2626]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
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
                  placeholder="REG-C5CCD574"
                  className="broadcast-input font-mono uppercase"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                  Registered Email or Phone
                </label>
                <input
                  required
                  value={lookupContact}
                  onChange={(e) => setLookupContact(e.target.value)}
                  placeholder="player@domain.com or phone number"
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
                <span>{lookupBusy ? "Checking Status..." : "Check Live Status"}</span>
              </button>
            </form>

            {/* Live Status Result Card */}
            <div className="broadcast-card p-6 lg:col-span-7">
              {!trackedPlayer ? (
                <div className="flex h-full min-h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-8 text-center">
                  <Search className="h-7 w-7 text-[#64748B]" />
                  <p className="mt-3 text-sm font-bold text-[#0F172A]">
                    Live Player Status Tracker
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-[#64748B]">
                    Check whether your profile is pending review, approved with a
                    base price, currently on the auction block, or sold to a team.
                    Updates automatically in real time.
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
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
                      <div className="flex items-center gap-4">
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
                          <h3 className="font-display text-xl font-bold text-[#0F172A]">
                            {trackedPlayer.name}
                          </h3>
                          <p className="text-xs text-[#64748B]">
                            {trackedPlayer.role.replace("_", " ")}
                            {trackedPlayer.jersey_number !== null
                              ? ` · Jersey #${trackedPlayer.jersey_number}`
                              : ""}{" "}
                            · {trackedPlayer.batting_style}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-black uppercase tracking-wider ${
                          isSold
                            ? "border-[#059669]/60 bg-[#059669]/15 text-[#059669]"
                            : isRejected
                              ? "border-[#DC2626]/60 bg-[#DC2626]/15 text-[#DC2626]"
                              : isOnBlock
                                ? "border-[#EA580C]/60 bg-[#EA580C]/15 text-[#EA580C]"
                                : isUnsold
                                  ? "border-[#E2E8F0] bg-[#EEF2F7] text-[#334155]"
                                  : isApproved
                                    ? "border-[#1D4ED8]/60 bg-[#1D4ED8]/20 text-[#1D4ED8]"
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
                              ? "NOT APPROVED"
                              : isOnBlock
                                ? "ON AUCTION BLOCK"
                                : isUnsold
                                  ? "UNSOLD (RE-AUCTION POOL)"
                                  : isApproved
                                    ? "APPROVED · IN AUCTION POOL"
                                    : "PENDING ADMIN REVIEW"}
                        </span>
                      </span>
                    </div>

                    {/* 4-Stage Progress Bar */}
                    {!isRejected ? (
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {[
                          { step: 1, label: "Submitted" },
                          { step: 2, label: "Admin Approved" },
                          { step: 3, label: "Auction Stage" },
                          { step: 4, label: isUnsold ? "Unsold Pool" : "Sold to Team" },
                        ].map((s) => {
                          const done = stageIndex >= s.step;
                          const current = stageIndex === s.step;
                          return (
                            <div
                              key={s.step}
                              className={`rounded-lg border px-3 py-2 text-center ${
                                current
                                  ? "border-[#1D4ED8] bg-[#1D4ED8]/20 text-[#0F172A]"
                                  : done
                                    ? "border-[#059669]/50 bg-[#059669]/10 text-[#059669]"
                                    : "border-[#E2E8F0] bg-[#EEF2F7] text-[#64748B]"
                              }`}
                            >
                              <p className="font-mono text-[10px] font-bold">
                                STEP {s.step}
                              </p>
                              <p className="mt-0.5 text-xs font-bold">{s.label}</p>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-[#DC2626]/50 bg-[#DC2626]/10 p-4 text-xs text-[#DC2626]">
                        Your registration was not approved for this tournament auction pool. Contact the tournament desk on{" "}
                        <Link href="/contact" className="font-bold underline">
                          /contact
                        </Link>{" "}
                        if you have questions.
                      </div>
                    )}

                    {/* Auction / Team Assignment Details */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-4">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                          Assigned Base Price
                        </p>
                        <p className="mt-1 font-mono text-lg font-extrabold text-[#0F172A] tabular-nums">
                          {trackedPlayer.base_price > 0
                            ? formatCurrencyINR(trackedPlayer.base_price)
                            : "Pending Admin"}
                        </p>
                      </div>

                      <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-4">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                          {isSold
                            ? "Final Sold Price"
                            : isOnBlock
                              ? "Live Highest Bid"
                              : "Auction Pool Status"}
                        </p>
                        <p className="mt-1 font-mono text-lg font-extrabold text-[#059669] tabular-nums">
                          {isSold
                            ? formatCurrencyINR(trackedPlayer.sold_price)
                            : isOnBlock
                              ? formatCurrencyINR(
                                  trackedPlayer.current_highest_bid ||
                                    trackedPlayer.base_price
                                )
                              : isUnsold
                                ? "Unsold"
                                : isApproved
                                  ? "Ready for Auction"
                                  : "Awaiting Approval"}
                        </p>
                      </div>
                    </div>

                    {isSold && trackedPlayer.team && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#059669]/50 bg-[#059669]/10 p-4">
                        <div className="flex items-center gap-3">
                          <TeamLogo
                            name={trackedPlayer.team.name}
                            shortCode={trackedPlayer.team.short_code}
                            logoUrl={trackedPlayer.team.logo_url}
                            primaryColor={trackedPlayer.team.primary_color}
                            size="md"
                          />
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-[#059669]">
                              Acquired Franchise
                            </p>
                            <p className="font-display text-base font-bold text-[#0F172A]">
                              {trackedPlayer.team.name} ({trackedPlayer.team.short_code})
                            </p>
                          </div>
                        </div>
                        <span className="font-mono text-sm font-black text-[#059669] tabular-nums">
                          {formatCurrencyINR(trackedPlayer.sold_price)}
                        </span>
                      </div>
                    )}

                    {isOnBlock && trackedPlayer.leading_team && (
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#EA580C]/50 bg-[#EA580C]/10 p-4">
                        <div className="flex items-center gap-3">
                          <TeamLogo
                            name={trackedPlayer.leading_team.name}
                            shortCode={trackedPlayer.leading_team.short_code}
                            logoUrl={trackedPlayer.leading_team.logo_url}
                            primaryColor={trackedPlayer.leading_team.primary_color}
                            size="md"
                          />
                          <div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-[#EA580C]">
                              Currently Leading Bid
                            </p>
                            <p className="font-display text-base font-bold text-[#0F172A]">
                              {trackedPlayer.leading_team.name}
                            </p>
                          </div>
                        </div>
                        <Link href="/dashboard" className="broadcast-btn-secondary text-xs">
                          Watch Live
                        </Link>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </section>
        ) : submitted ? (
          <section className="broadcast-card p-6 sm:p-8">
            <div className="flex flex-col items-start gap-6 sm:flex-row sm:items-center">
              <PlayerAvatar
                name={submitted.name}
                photoUrl={submitted.photoUrl}
                size="xl"
                accentColor="#059669"
              />
              <div className="space-y-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#059669]/60 bg-[#059669]/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#059669]">
                  <CheckCircle2 className="h-4 w-4" />
                  Registration Submitted · Pending Admin Review
                </span>
                <h2 className="font-display text-2xl font-bold text-[#0F172A]">
                  {submitted.name}
                </h2>
                <p className="text-sm text-[#334155]">
                  Reference ID:{" "}
                  <code className="rounded bg-[#EEF2F7] px-2 py-0.5 font-mono text-xs font-bold text-[#1D4ED8]">
                    REG-{submitted.registrationId}
                  </code>{" "}
                  · Role:{" "}
                  <strong className="text-[#0F172A]">
                    {submitted.role.replace("_", " ")}
                  </strong>
                </p>
                <p className="max-w-xl text-xs leading-relaxed text-[#64748B]">
                  Your Reference ID is saved automatically in your{" "}
                  <Link href="/account" className="font-semibold text-[#1D4ED8] hover:underline">
                    User Panel
                  </Link>
                  . You can also track your approval status, assigned base price,
                  and live auction lot anytime under{" "}
                  <strong className="text-[#0F172A]">Check Status</strong> or in the{" "}
                  <Link href="/auction/live" className="font-semibold text-[#1D4ED8] hover:underline">
                    Live Auction Room
                  </Link>
                  .
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const ref = `REG-${submitted.registrationId}`;
                      setLookupRef(ref);
                      setLookupContact(submitted.contact);
                      setPageView("status");
                      void fetchPlayerStatus(ref, submitted.contact, false);
                    }}
                    className="broadcast-btn-primary text-xs"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>Track My Live Status</span>
                  </button>
                  <Link href="/account" className="broadcast-btn-secondary text-xs">
                    Open User Panel (Reference ID)
                  </Link>
                  <Link href="/auction/live" className="broadcast-btn-secondary text-xs">
                    Live Auction Room
                  </Link>
                  <button
                    type="button"
                    onClick={resetForAnotherRegistration}
                    className="broadcast-btn-secondary text-xs"
                  >
                    Register Another Player
                  </button>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Registration Form */}
            <form
              onSubmit={handleSubmit}
              className="broadcast-card space-y-5 p-6 lg:col-span-8"
            >
              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-[#DC2626]/60 bg-[#DC2626]/15 p-3.5 text-xs text-[#DC2626]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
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

              {/* Photo Drag-and-Drop Uploader */}
              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-[#334155]">
                  Player Headshot Photo (JPG, PNG, or WebP · Max 5 MB)
                </label>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                  className={`flex flex-col items-center justify-between gap-4 rounded-xl border-2 border-dashed p-4 transition sm:flex-row ${
                    dragActive
                      ? "border-[#1D4ED8] bg-[#1D4ED8]/10"
                      : "border-[#E2E8F0] bg-[#EEF2F7]"
                  }`}
                >
                  <div className="flex items-center gap-4">
                    <PlayerAvatar
                      name={name || "Your Name"}
                      photoUrl={photoUrl}
                      size="lg"
                      accentColor="#1D4ED8"
                    />
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-[#0F172A]">
                        {photoUploading
                          ? "Uploading player photo..."
                          : photoUrl
                            ? "Photo uploaded and ready"
                            : "Drag and drop a headshot here"}
                      </p>
                      <p className="text-xs text-[#64748B]">
                        Displayed on the Live Auction stage, Broadcast Hub, and
                        Franchise Squad cards.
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
                      onChange={handleFileInputChange}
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
                      <span>{photoUrl ? "Change Photo" : "Select Photo"}</span>
                    </button>
                    {photoUrl && (
                      <button
                        type="button"
                        onClick={() => setPhotoUrl("")}
                        className="broadcast-btn-danger px-2.5 py-2 text-xs"
                        title="Remove uploaded photo"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Personal & Contact Info */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Full Name *
                  </label>
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Rohan Deshmukh"
                    className="broadcast-input"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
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

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    value={dateOfBirth}
                    onChange={(e) => {
                      setDateOfBirth(e.target.value);
                      const derived = computeAge(e.target.value);
                      if (derived) setAge(derived);
                    }}
                    className="broadcast-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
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
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Preferred Jersey #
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

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Contact Phone *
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
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Contact Email *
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

              {/* Cricket Role & Styles */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Playing Role *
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
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Batting Style *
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
                  <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                    Bowling Style *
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

              {/* Career Stats / Bio Summary */}
              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#64748B]">
                  Career Stats &amp; Playing Profile *
                </label>
                <textarea
                  required
                  minLength={10}
                  maxLength={800}
                  rows={4}
                  value={statsSummary}
                  onChange={(e) => setStatsSummary(e.target.value)}
                  placeholder="List recent tournament runs, strike rate, bowling economy, club experience, or notable performances..."
                  className="broadcast-input"
                />
              </div>

              {/* Under-18 Guardian Consent, Terms & Data Usage Disclosure */}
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

              <DataUsageDisclosure variant="player-registration" />

              {/* Cloudflare Turnstile */}
              <TurnstileWidget
                onVerify={setTurnstileToken}
                resetSignal={turnstileReset}
              />

              <button
                type="submit"
                disabled={submitting || photoUploading || !playerCompliance.ok}
                className="broadcast-btn-primary w-full py-3 disabled:cursor-not-allowed disabled:opacity-55"
              >
                <UserPlus className="h-4 w-4" />
                <span>
                  {submitting
                    ? "Submitting Registration..."
                    : "Submit Auction Pool Application"}
                </span>
              </button>
            </form>

            {/* Right Column: Live Broadcast Card Preview & Approval Flow */}
            <aside className="space-y-4 lg:col-span-4">
              <div className="broadcast-card p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                  <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#0F172A]">
                    Auction Stage Card Preview
                  </h2>
                  <ImagePlus className="h-4 w-4 text-[#1D4ED8]" />
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-4 space-y-3">
                  <div className="flex items-center gap-3.5">
                    <PlayerAvatar
                      name={name || "Your Name"}
                      photoUrl={photoUrl}
                      size="lg"
                      accentColor="#EA580C"
                    />
                    <div className="min-w-0">
                      <span className="inline-block rounded border border-[#1D4ED8]/50 bg-[#1D4ED8]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#1D4ED8]">
                        {ROLE_OPTIONS.find((r) => r.value === role)?.label}
                      </span>
                      <p className="mt-1 truncate font-display text-lg font-bold text-[#0F172A]">
                        {name.trim() || "Player Full Name"}
                      </p>
                      <p className="text-xs text-[#64748B]">
                        {nationality || "India"}
                        {age ? ` · Age ${age}` : ""}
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

                  <p className="text-xs leading-relaxed text-[#64748B]">
                    {statsSummary.trim() ||
                      "Your career highlights and club stats will appear here for team scouts and auctioneers."}
                  </p>
                </div>
              </div>

              <div className="broadcast-card p-5 space-y-3 text-xs text-[#334155]">
                <h2 className="flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wider text-[#0F172A]">
                  <ShieldCheck className="h-4 w-4 text-[#059669]" />
                  Approval Workflow
                </h2>
                <ol className="list-decimal space-y-2 pl-4 text-[#64748B]">
                  <li>
                    Registration enters the Admin queue as{" "}
                    <strong className="text-[#0F172A]">PENDING</strong> in the{" "}
                    <strong className="text-[#0F172A]">POOL</strong>.
                  </li>
                  <li>
                    Tournament administrators verify details, review your photo,
                    and assign your official auction{" "}
                    <strong className="text-[#0F172A]">base price</strong>.
                  </li>
                  <li>
                    Once marked{" "}
                    <strong className="text-[#059669]">APPROVED</strong>, you
                    appear automatically in the Live Auction Controller pool.
                  </li>
                </ol>
              </div>
            </aside>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}

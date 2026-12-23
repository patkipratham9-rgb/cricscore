"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  CalendarPlus,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Database,
  Eye,
  EyeOff,
  ExternalLink,
  Gavel,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Plus,
  Save,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCog,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import {
  AdminKpiSummary,
  AdminSkeletonShimmer,
  AdminTabPanel,
} from "@/components/AdminMotion";
import {
  ADMIN_DRAFT_STORAGE_KEY,
  AdminSessionGuard,
} from "@/components/AdminSessionGuard";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { DataUsageDisclosure } from "@/components/DataUsageDisclosure";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
import { notifyLiveUpdate, useRealtimeSync } from "@/hooks/useRealtimeSync";
import { formatDateTimeIST } from "@/lib/date-ist";
import {
  apiFetch,
  OP_ADMIN_AUCTION,
  OP_ADMIN_CONFIG,
  OP_ADMIN_CONTROLLERS,
  OP_ADMIN_MATCH,
  OP_ADMIN_MATCHES,
  OP_ADMIN_MESSAGE,
  OP_ADMIN_OVERVIEW,
  OP_ADMIN_PASSWORD,
  OP_ADMIN_PLAYER,
  OP_ADMIN_PLAYERS,
  OP_ADMIN_TEAM,
  OP_ADMIN_TEAMS,
  OP_ADMIN_WHATSAPP,
  OP_AUTH_2FA_QR,
  OP_UPLOAD_TEAM_LOGO,
} from "@/lib/client-api";
import { formatCurrencyINR } from "@/lib/scoring";
import type {
  ContactMessageRecord,
  ContactTicketStatus,
  DashboardSnapshot,
  MatchStatus,
  PlayerRecord,
  PlayerRole,
  PublicUser,
  SessionPayload,
  WhatsAppAlertConfig,
  WhatsAppAlertLog,
} from "@/types";

export interface AdminOverviewData extends DashboardSnapshot {
  users: PublicUser[];
  controllers: PublicUser[];
  teamAccounts: PublicUser[];
  contactMessages: ContactMessageRecord[];
  whatsappConfig: WhatsAppAlertConfig;
  whatsappLogs: WhatsAppAlertLog[];
}

interface AdminClientProps {
  session: SessionPayload;
  initialData: AdminOverviewData;
}

type AdminTab =
  | "registrations"
  | "teams"
  | "controllers"
  | "overrides"
  | "messages"
  | "whatsapp"
  | "config";

export function AdminClient({ session, initialData }: AdminClientProps) {
  const router = useRouter();
  const [data, setData] = useState<AdminOverviewData>(initialData);
  const [activeTab, setActiveTab] = useState<AdminTab>("teams");
  const [regFilter, setRegFilter] = useState<"PENDING" | "APPROVED" | "REJECTED" | "ALL">("PENDING");
  const [regBasePrices, setRegBasePrices] = useState<Record<string, string>>({});
  const [msgStatuses, setMsgStatuses] = useState<Record<string, ContactTicketStatus>>({});
  const [msgReplies, setMsgReplies] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshingData, setRefreshingData] = useState(false);
  const prefersReducedMotion = useReducedMotion();

  // Tournament Config Form
  const [cfgName, setCfgName] = useState(initialData.config.tournament_name);
  const [cfgSeason, setCfgSeason] = useState(initialData.config.season_label);
  const [cfgMaxTeams, setCfgMaxTeams] = useState(initialData.config.max_teams);
  const [cfgOvers, setCfgOvers] = useState(initialData.config.overs_per_innings);
  const [cfgPurse, setCfgPurse] = useState(initialData.config.default_purse_limit);
  const [cfgRules, setCfgRules] = useState(initialData.config.rules_text);
  const [cfgAuctionLive, setCfgAuctionLive] = useState(initialData.config.auction_live);

  // Admin 2FA QR Viewer
  const [qrInfo, setQrInfo] = useState<{
    qrDataUrl: string;
    secret: string;
  } | null>(null);

  // Admin Password Change Form (with mandatory 2-Step Verification)
  const [curAdminPw, setCurAdminPw] = useState("");
  const [newAdminPw, setNewAdminPw] = useState("");
  const [confirmAdminPw, setConfirmAdminPw] = useState("");
  const [adminTotpCode, setAdminTotpCode] = useState("");
  const [showAdminPw, setShowAdminPw] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);

  // WhatsApp Community Alerts State (Manual Queue & One-Click Share)
  const [waEnabled, setWaEnabled] = useState(initialData.whatsappConfig.enabled);
  const [waNotifyNext, setWaNotifyNext] = useState(
    initialData.whatsappConfig.notify_next_match
  );
  const [waNotifyToss, setWaNotifyToss] = useState(
    initialData.whatsappConfig.notify_toss_result
  );
  const [waNotifyComplete, setWaNotifyComplete] = useState(
    initialData.whatsappConfig.notify_match_completed
  );
  const [waIncludeUpNext, setWaIncludeUpNext] = useState(
    initialData.whatsappConfig.include_next_match_after_result
  );
  const [waBreakNote, setWaBreakNote] = useState("");
  const [waManualMatchId, setWaManualMatchId] = useState(
    initialData.matches[0]?.id || ""
  );
  const [waManualEvent, setWaManualEvent] = useState<
    "NEXT_MATCH" | "TOSS_RESULT" | "MATCH_COMPLETED"
  >("NEXT_MATCH");
  const [copiedAlertId, setCopiedAlertId] = useState<string | null>(null);

  // New Team Form
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [tName, setTName] = useState("");
  const [tCode, setTCode] = useState("");
  const [tLogoUrl, setTLogoUrl] = useState("");
  const [tLogoUploading, setTLogoUploading] = useState(false);
  const [tPrincipal, setTPrincipal] = useState("");
  const [tPrincipalEmail, setTPrincipalEmail] = useState("");
  const [tPurse, setTPurse] = useState(initialData.config.default_purse_limit);
  const [tUsername, setTUsername] = useState("");
  const [tLoginEmail, setTLoginEmail] = useState("");
  const [tPassword, setTPassword] = useState("");

  // New Controller Form
  const [cName, setCName] = useState("");
  const [cUsername, setCUsername] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [cPassword, setCPassword] = useState("");
  const [cDesignation, setCDesignation] = useState<"REFEREE" | "CONTROLLER">("REFEREE");

  // New Match Form
  const [mTitle, setMTitle] = useState("");
  const [mVenue, setMVenue] = useState("");
  const [mDate, setMDate] = useState(
    new Date(Date.now() + 86400000).toISOString().slice(0, 16)
  );
  const [mTeamA, setMTeamA] = useState(initialData.teams[0]?.id || "");
  const [mTeamB, setMTeamB] = useState(initialData.teams[1]?.id || "");
  const [mController, setMController] = useState(
    initialData.controllers[0]?.id || ""
  );

  // New Player Form
  const [pName, setPName] = useState("");
  const [pRole, setPRole] = useState<PlayerRole>("BATTER");
  const [pTeamId, setPTeamId] = useState("");
  const [pJersey, setPJersey] = useState("7");
  const [pBasePrice, setPBasePrice] = useState("500000");

  const refreshAdmin = useCallback(async (showSkeleton = false) => {
    if (showSkeleton) setRefreshingData(true);
    try {
      const res = await apiFetch(OP_ADMIN_OVERVIEW, { cache: "no-store" });
      if (res.status === 401) {
        router.replace("/login?next=/admin&reason=session_expired");
        return;
      }
      if (res.ok) {
        const next = (await res.json()) as AdminOverviewData;
        setData(next);
      }
    } catch {
      // ignore
    } finally {
      if (showSkeleton) setRefreshingData(false);
    }
  }, [router]);

  // Auto-restore non-sensitive unsaved form drafts from sessionStorage after re-login (zero tokens stored)
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(ADMIN_DRAFT_STORAGE_KEY);
      if (!raw) return;
      const draft = JSON.parse(raw) as {
        activeTab?: AdminTab;
        cfgName?: string;
        cfgSeason?: string;
        cfgRules?: string;
        mTitle?: string;
        mVenue?: string;
        tName?: string;
        tCode?: string;
        waBreakNote?: string;
      };
      if (draft.activeTab) setActiveTab(draft.activeTab);
      if (typeof draft.cfgName === "string") setCfgName(draft.cfgName);
      if (typeof draft.cfgSeason === "string") setCfgSeason(draft.cfgSeason);
      if (typeof draft.cfgRules === "string") setCfgRules(draft.cfgRules);
      if (typeof draft.mTitle === "string") setMTitle(draft.mTitle);
      if (typeof draft.mVenue === "string") setMVenue(draft.mVenue);
      if (typeof draft.tName === "string") setTName(draft.tName);
      if (typeof draft.tCode === "string") setTCode(draft.tCode);
      if (typeof draft.waBreakNote === "string") setWaBreakNote(draft.waBreakNote);
      window.sessionStorage.removeItem(ADMIN_DRAFT_STORAGE_KEY);
      setStatusMessage({
        type: "ok",
        text: "Restored your unsaved draft from your previous session.",
      });
    } catch {
      // ignore invalid sessionStorage draft
    }
  }, []);

  const persistAdminDraft = useCallback(() => {
    try {
      window.sessionStorage.setItem(
        ADMIN_DRAFT_STORAGE_KEY,
        JSON.stringify({
          activeTab,
          cfgName,
          cfgSeason,
          cfgRules,
          mTitle,
          mVenue,
          tName,
          tCode,
          waBreakNote,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [activeTab, cfgName, cfgSeason, cfgRules, mTitle, mVenue, tName, tCode, waBreakNote]);

  const saveConfigDraftNow = useCallback(async () => {
    persistAdminDraft();
    const res = await apiFetch(OP_ADMIN_CONFIG, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tournament_name: cfgName,
        season_label: cfgSeason,
        max_teams: Number(cfgMaxTeams),
        overs_per_innings: Number(cfgOvers),
        default_purse_limit: Number(cfgPurse),
        rules_text: cfgRules,
        auction_live: cfgAuctionLive,
      }),
    });
    if (res.ok) {
      window.sessionStorage.removeItem(ADMIN_DRAFT_STORAGE_KEY);
      setStatusMessage({ type: "ok", text: "Changes saved before session expiry." });
    }
  }, [
    persistAdminDraft,
    cfgName,
    cfgSeason,
    cfgMaxTeams,
    cfgOvers,
    cfgPurse,
    cfgRules,
    cfgAuctionLive,
  ]);

  const realtimeStatus = useRealtimeSync(refreshAdmin);

  function notify(type: "ok" | "err", text: string) {
    setStatusMessage({ type, text });
    setTimeout(() => {
      setStatusMessage((prev) => (prev?.text === text ? null : prev));
    }, 5000);
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_CONFIG, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tournament_name: cfgName,
          season_label: cfgSeason,
          max_teams: Number(cfgMaxTeams),
          overs_per_innings: Number(cfgOvers),
          default_purse_limit: Number(cfgPurse),
          rules_text: cfgRules,
          auction_live: cfgAuctionLive,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      notify("ok", "Tournament configuration updated.");
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleChangeAdminPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!curAdminPw || !newAdminPw || !confirmAdminPw) {
      notify("err", "Fill in current password, new password, and confirmation.");
      return;
    }
    if (newAdminPw !== confirmAdminPw) {
      notify("err", "New password and confirmation do not match.");
      return;
    }
    if (!/^\d{6}$/.test(adminTotpCode.trim())) {
      notify("err", "Enter a valid 6-digit 2-Step Verification (TOTP) code.");
      return;
    }
    setPwSaving(true);
    try {
      const res = await apiFetch(OP_ADMIN_PASSWORD, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: curAdminPw,
          newPassword: newAdminPw,
          confirmPassword: confirmAdminPw,
          totpCode: adminTotpCode.trim(),
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Password update failed.");
      setCurAdminPw("");
      setNewAdminPw("");
      setConfirmAdminPw("");
      setAdminTotpCode("");
      if (out.requiresRelogin) {
        router.replace(out.redirectTo || "/login?next=/admin&reason=password_changed");
        router.refresh();
        return;
      }
      notify("ok", out.message || "Admin password updated successfully.");
    } catch (err) {
      notify(
        "err",
        err instanceof Error ? err.message : "Failed to update admin password."
      );
    } finally {
      setPwSaving(false);
    }
  }

  async function handleSaveWhatsAppConfig(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_WHATSAPP, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: waEnabled,
          notify_next_match: waNotifyNext,
          notify_toss_result: waNotifyToss,
          notify_match_completed: waNotifyComplete,
          include_next_match_after_result: waIncludeUpNext,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Failed to save WhatsApp settings.");
      notify("ok", "WhatsApp Community alert settings saved.");
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleWhatsAppAction(
    payload:
      | {
          action: "SEND_MATCH_ALERT";
          matchId: string;
          eventType: "NEXT_MATCH" | "TOSS_RESULT" | "MATCH_COMPLETED";
        }
      | {
          action: "SEND_BREAK_ALERT";
          breakType: "BREAK" | "TEA_BREAK" | "LUNCH_BREAK";
          resumeNote?: string;
        }
      | { action: "CLEAR_LOGS" },
    successLabel: string
  ) {
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_WHATSAPP, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Alert action failed.");
      if (Array.isArray(out.logs)) {
        setData((prev) => ({ ...prev, whatsappLogs: out.logs }));
      }
      notify("ok", successLabel);
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Alert generation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyAlertText(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedAlertId(id);
      setTimeout(() => {
        setCopiedAlertId((cur) => (cur === id ? null : cur));
      }, 2000);
    } catch {
      notify("err", "Unable to copy alert text to clipboard.");
    }
  }

  async function handleLoadAdmin2FAQr() {
    try {
      const res = await apiFetch(OP_AUTH_2FA_QR);
      const out = await res.json();
      if (res.ok) setQrInfo({ qrDataUrl: out.qrDataUrl, secret: out.secret });
    } catch {
      notify("err", "Failed to load 2FA QR.");
    }
  }

  async function uploadTeamLogo(file: File): Promise<string> {
    const allowed = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!allowed.has(file.type)) {
      throw new Error("Only JPG, PNG, and WebP logo files are accepted.");
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error("Team logo must be 5 MB or smaller.");
    }
    const fd = new FormData();
    fd.append("file", file);
    const res = await apiFetch(OP_UPLOAD_TEAM_LOGO, {
      method: "POST",
      body: fd,
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error || "Logo upload failed.");
    return out.logoUrl as string;
  }

  async function handleNewTeamLogoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setTLogoUploading(true);
    try {
      const url = await uploadTeamLogo(file);
      setTLogoUrl(url);
      notify("ok", "Team logo uploaded and ready.");
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Logo upload failed.");
    } finally {
      setTLogoUploading(false);
    }
  }

  async function handleReplaceExistingTeamLogo(
    teamId: string,
    teamName: string,
    file: File
  ) {
    setBusy(true);
    try {
      const url = await uploadTeamLogo(file);
      await handleUpdateTeamPurseOrPrincipal(teamId, { logo_url: url });
      notifyLiveUpdate("teams");
      notify("ok", `Updated logo for ${teamName}.`);
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Logo update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateTeam(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_TEAMS, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: tName,
          short_code: tCode,
          logo_url: tLogoUrl,
          primary_color: "#1D4ED8",
          secondary_color: "#090D16",
          principal_name: tPrincipal,
          principal_email: tPrincipalEmail,
          purse_limit: Number(tPurse),
          login_username: tUsername,
          login_email: tLoginEmail,
          login_password: tPassword,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setTName("");
      setTCode("");
      setTLogoUrl("");
      setTPrincipal("");
      setTPrincipalEmail("");
      setTUsername("");
      setTLoginEmail("");
      setTPassword("");
      notifyLiveUpdate("teams");
      notify("ok", `Created ${out.team.name} with bcryptjs-hashed credentials.`);
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Create team failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateTeamPurseOrPrincipal(
    teamId: string,
    patch: Record<string, unknown>
  ) {
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_TEAM, {
        id: teamId,
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      notify("ok", "Team record updated.");
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReviewRegistration(
    player: PlayerRecord,
    decision: "APPROVED" | "REJECTED"
  ) {
    setBusy(true);
    try {
      const rawPrice =
        regBasePrices[player.id] ??
        String(player.base_price > 0 ? player.base_price : 500000);
      const parsedPrice = Math.max(0, Number(rawPrice) || 0);

      if (decision === "APPROVED" && parsedPrice <= 0) {
        notify("err", `Set a valid base price (> ₹0) before approving ${player.name}.`);
        setBusy(false);
        return;
      }

      const res = await apiFetch(OP_ADMIN_PLAYER, {
        id: player.id,
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          registration_status: decision,
          base_price: decision === "APPROVED" ? parsedPrice : player.base_price,
          auction_status: "POOL",
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Review update failed.");

      notifyLiveUpdate("players");
      notifyLiveUpdate("auction");
      notify(
        "ok",
        decision === "APPROVED"
          ? `Approved ${player.name} for Live Auction at base price ${formatCurrencyINR(parsedPrice)}.`
          : `Rejected registration for ${player.name}.`
      );
      await refreshAdmin();
    } catch (err) {
      notify(
        "err",
        err instanceof Error ? err.message : "Could not update registration."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTeam(teamId: string, name: string) {
    if (
      !confirm(
        `Permanently delete "${name}" and erase ALL its database records (team login, assigned players, uploaded player photos, matches, ball events, and auction bids)? This cannot be undone.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_TEAM, { id: teamId, method: "DELETE" });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Delete failed");
      notifyLiveUpdate("teams");
      notifyLiveUpdate("players");
      notifyLiveUpdate("matches");
      notifyLiveUpdate("auction");
      notify(
        "ok",
        `Erased "${name}" and all linked data (${out.playersDeleted ?? 0} players, ${out.matchesDeleted ?? 0} matches, ${out.ballsDeleted ?? 0} balls, ${out.bidsDeleted ?? 0} bids, ${out.usersDeleted ?? 0} logins).`
      );
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemovePlayerFromTeam(
    player: PlayerRecord,
    teamName?: string
  ) {
    const paid = Math.max(0, player.sold_price || player.auction_price || 0);
    const refundNote =
      paid > 0
        ? ` and refund ${formatCurrencyINR(paid)} to ${teamName || "the team"}'s purse`
        : "";
    if (
      !confirm(
        `Remove ${player.name} from ${teamName || "this team"}${refundNote}? The player will return to the available auction pool.`
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_PLAYER, {
        id: player.id,
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "REMOVE_FROM_TEAM",
          refund_purse: true,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Failed to remove player.");
      notifyLiveUpdate("players");
      notifyLiveUpdate("auction");
      const refunded = Number(out.refundedAmount || 0);
      notify(
        "ok",
        refunded > 0
          ? `Removed ${player.name} from ${teamName || "team"} (refunded ${formatCurrencyINR(refunded)}).`
          : `Removed ${player.name} from ${teamName || "team"} and returned to auction pool.`
      );
      await refreshAdmin();
    } catch (err) {
      notify(
        "err",
        err instanceof Error ? err.message : "Failed to remove player from team."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateMessage(msg: ContactMessageRecord) {
    const nextStatus = msgStatuses[msg.id] ?? msg.status ?? "OPEN";
    const nextReply = msgReplies[msg.id] ?? msg.admin_reply ?? "";
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_MESSAGE, {
        id: msg.id,
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          admin_reply: nextReply,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Failed to update message.");
      notifyLiveUpdate("contact");
      notify(
        "ok",
        `Updated ticket ${msg.ticket_code} to ${nextStatus.replace("_", " ")}.`
      );
      await refreshAdmin();
    } catch (err) {
      notify(
        "err",
        err instanceof Error ? err.message : "Could not update message."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteMessage(msg: ContactMessageRecord) {
    if (!confirm(`Delete message "${msg.subject}" (${msg.ticket_code})?`)) return;
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_MESSAGE, {
        id: msg.id,
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete message.");
      notify("ok", `Deleted message ${msg.ticket_code}.`);
      await refreshAdmin();
    } catch (err) {
      notify(
        "err",
        err instanceof Error ? err.message : "Could not delete message."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePlayer(player: PlayerRecord) {
    if (!confirm(`Permanently delete player "${player.name}"?`)) return;
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_PLAYER, {
        id: player.id,
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete player.");
      notifyLiveUpdate("players");
      notifyLiveUpdate("auction");
      notify("ok", `Deleted player "${player.name}".`);
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateController(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_CONTROLLERS, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: cName,
          username: cUsername,
          email: cEmail,
          password: cPassword,
          designation: cDesignation,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setCName("");
      setCUsername("");
      setCEmail("");
      setCPassword("");
      notify(
        "ok",
        `${cDesignation === "REFEREE" ? "Match Referee" : "Match Controller"} '${out.controller.username}' created.`
      );
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Creation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteController(id: string, username: string) {
    if (
      !confirm(
        `Remove match referee '${username}'? Any match assigned to them will become unassigned.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_CONTROLLERS, {
        query: { id },
        method: "DELETE",
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Failed to remove match referee.");
      notify("ok", `Match Referee '${username}' removed.`);
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Removal failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateMatch(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const resolvedTeamA =
        mTeamA && data.teams.some((t) => t.id === mTeamA)
          ? mTeamA
          : data.teams[0]?.id || "";
      const resolvedTeamB =
        mTeamB && data.teams.some((t) => t.id === mTeamB) && mTeamB !== resolvedTeamA
          ? mTeamB
          : data.teams.find((t) => t.id !== resolvedTeamA)?.id || "";
      if (!resolvedTeamA || !resolvedTeamB) {
        throw new Error("Register at least 2 distinct teams before scheduling a match.");
      }

      const res = await apiFetch(OP_ADMIN_MATCHES, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: mTitle,
          venue: mVenue,
          scheduled_at: new Date(mDate).toISOString(),
          team_a_id: resolvedTeamA,
          team_b_id: resolvedTeamB,
          controller_user_id: mController || null,
          overs_limit: data.config.overs_per_innings,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setMTitle("");
      setMVenue("");
      notify("ok", `Scheduled ${out.match.title}.`);
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Schedule failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignController(matchId: string, controllerId: string) {
    try {
      const res = await apiFetch(OP_ADMIN_MATCH, {
        id: matchId,
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ controller_user_id: controllerId || null }),
      });
      if (!res.ok) throw new Error("Assignment failed.");
      notify("ok", "Controller assignment saved.");
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Update failed.");
    }
  }

  async function handleMatchOverride(
    matchId: string,
    patch: {
      status?: MatchStatus;
      winner_team_id?: string | null;
      result_summary?: string;
    }
  ) {
    try {
      const res = await apiFetch(OP_ADMIN_MATCH, {
        id: matchId,
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      notify("ok", "Match override applied & points table synced.");
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Override failed.");
    }
  }

  async function handleCreatePlayer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_PLAYERS, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: pName,
          role: pRole,
          team_id: pTeamId || null,
          jersey_number: Number(pJersey) || null,
          base_price: Number(pBasePrice) || 200000,
          auction_status: pTeamId ? "SOLD" : "UPCOMING",
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setPName("");
      notify("ok", `Added player ${out.player.name}.`);
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Failed to add player.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAuctionAdmin(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await apiFetch(OP_ADMIN_AUCTION, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      notify("ok", "Auction state updated live.");
      await refreshAdmin();
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Auction error.");
    } finally {
      setBusy(false);
    }
  }

  const teamMap = new Map(data.teams.map((t) => [t.id, t]));
  const activeAuctionPlayer = data.players.find(
    (p) => p.auction_status === "ON_BLOCK"
  );
  const pendingRegCount = data.players.filter(
    (p) => p.registration_status === "PENDING"
  ).length;
  const openDeskMsgCount = (data.contactMessages || []).filter(
    (m) => m.status !== "RESOLVED"
  ).length;
  const liveMatchCount = data.matches.filter(
    (m) => m.status === "LIVE" || m.status === "TOSS"
  ).length;

  return (
    <div className="min-h-[100dvh] pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <Navbar
        session={session}
        realtimeStatus={realtimeStatus}
        tournamentName={data.config.tournament_name}
      />

      <main className="mx-auto max-w-7xl space-y-6 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Admin Command Panel" },
          ]}
        />

        <AdminSessionGuard
          sessionExp={session.exp}
          nextPath="/admin"
          onSaveDraft={persistAdminDraft}
          onSaveChanges={saveConfigDraftNow}
        />

        {/* Admin Security Header & Clean Single-Row Tab Bar */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#EA580C]/50 bg-[#EA580C]/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#EA580C]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  2FA Verified Admin Session
                </span>
              </div>
              <h1 className="mt-1.5 text-2xl font-black text-[#0F172A] sm:text-3xl">
                Admin Command Panel
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-xs text-[#64748B]">
                {data.teams.length} Teams · {data.players.length} Players · {data.matches.length} Matches
              </p>
              <Link
                href="/admin/database"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 text-xs font-bold text-[#0F172A] transition hover:border-[#1D4ED8] hover:text-[#0F172A]"
              >
                <Database className="h-3.5 w-3.5 text-[#1D4ED8]" />
                Database Inspector
              </Link>
            </div>
          </div>

          {/* Animated Staggered KPI Summary Cards */}
          <AdminKpiSummary
            totalUsers={data.users.length}
            totalTeams={data.teams.length}
            totalMatches={data.matches.length}
            liveMatches={liveMatchCount}
            pendingActions={pendingRegCount + openDeskMsgCount}
            pendingRegistrations={pendingRegCount}
            openMessages={openDeskMsgCount}
          />

          <nav
            aria-label="Admin sections"
            className="grid grid-cols-2 gap-2 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-2 sm:grid-cols-4 lg:grid-cols-7 shadow-[0_2px_12px_rgba(15,23,42,0.06)]"
          >
            {(
              [
                {
                  id: "registrations",
                  label: "Registrations",
                  icon: ClipboardList,
                  badgeCount: pendingRegCount,
                },
                { id: "teams", label: "Teams", icon: Users, badgeCount: 0 },
                { id: "controllers", label: "Matches", icon: UserCog, badgeCount: 0 },
                { id: "overrides", label: "Auction", icon: Gavel, badgeCount: 0 },
                {
                  id: "messages",
                  label: "Messages",
                  icon: Mail,
                  badgeCount: (data.contactMessages || []).length,
                },
                {
                  id: "whatsapp",
                  label: "WhatsApp",
                  icon: Bell,
                  badgeCount: (data.whatsappLogs || []).length,
                },
                { id: "config", label: "Settings", icon: Settings, badgeCount: 0 },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-2.5 text-xs font-bold whitespace-nowrap transition ${
                    isActive
                      ? "text-white"
                      : "text-[#334155] hover:bg-[#EEF2F7] hover:text-[#0F172A]"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="admin-active-tab-pill"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 460, damping: 36 }
                      }
                      className="absolute inset-0 rounded-lg bg-[#1D4ED8] shadow-glow"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        isActive ? "text-white" : "text-[#64748B]"
                      }`}
                    />
                    <span>{tab.label}</span>
                    {tab.badgeCount > 0 && (
                      <span className="rounded bg-[#EA580C] px-1.5 py-0.5 font-mono text-[10px] font-black leading-none text-white">
                        {tab.badgeCount}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {statusMessage && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
              statusMessage.type === "ok"
                ? "border-[#059669]/40 bg-[#059669]/10 text-[#059669]"
                : "border-[#DC2626]/40 bg-[#DC2626]/10 text-[#DC2626]"
            }`}
          >
            {statusMessage.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <ShieldAlert className="h-4 w-4 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
        )}

        {refreshingData ? (
          <AdminSkeletonShimmer rows={5} />
        ) : (
        <AdminTabPanel activeKey={activeTab}>
        {/* TAB 0: PLAYER REGISTRATION APPROVAL QUEUE */}
        {activeTab === "registrations" && (() => {
          const pendingCount = data.players.filter(
            (p) => p.registration_status === "PENDING"
          ).length;
          const approvedCount = data.players.filter(
            (p) => !p.registration_status || p.registration_status === "APPROVED"
          ).length;
          const rejectedCount = data.players.filter(
            (p) => p.registration_status === "REJECTED"
          ).length;

          const filteredRegs = data.players.filter((p) => {
            const st = p.registration_status || "APPROVED";
            if (regFilter === "ALL") return true;
            return st === regFilter;
          });

          return (
            <section className="broadcast-card space-y-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
                <div>
                  <h2 className="font-display text-base font-bold uppercase tracking-wider text-[#0F172A]">
                    Player Auction Registration Queue
                  </h2>
                  <p className="mt-0.5 text-xs text-[#64748B]">
                    Review incoming registrations from /register-player, inspect
                    uploaded photos, assign auction base prices, and approve
                    players into the live pool.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-1 text-xs font-bold">
                  {(
                    [
                      { id: "PENDING", label: `Pending (${pendingCount})` },
                      { id: "APPROVED", label: `Approved (${approvedCount})` },
                      { id: "REJECTED", label: `Rejected (${rejectedCount})` },
                      { id: "ALL", label: `All (${data.players.length})` },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setRegFilter(f.id)}
                      className={`rounded-md px-2.5 py-1.5 transition ${
                        regFilter === f.id
                          ? "bg-[#1D4ED8] text-white"
                          : "text-[#64748B] hover:text-[#0F172A]"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredRegs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-8 text-center text-xs text-[#64748B]">
                  No player registrations in the {regFilter.toLowerCase()} queue.
                  Players can apply publicly at{" "}
                  <code className="font-mono text-[#1D4ED8]">/register-player</code>.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {filteredRegs.map((player) => {
                    const regStatus = player.registration_status || "APPROVED";
                    const priceInput =
                      regBasePrices[player.id] ??
                      String(player.base_price > 0 ? player.base_price : 500000);
                    return (
                      <div
                        key={player.id}
                        className="broadcast-panel flex flex-col justify-between gap-4 p-4"
                      >
                        <div className="flex items-start gap-3.5">
                          <PlayerAvatar
                            name={player.name}
                            photoUrl={player.photo_url}
                            size="lg"
                            accentColor={
                              regStatus === "APPROVED"
                                ? "#059669"
                                : regStatus === "REJECTED"
                                  ? "#DC2626"
                                  : "#EA580C"
                            }
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="truncate font-display text-base font-bold text-[#0F172A]">
                                {player.name}
                                {player.jersey_number !== null && (
                                  <span className="ml-1.5 font-mono text-xs text-[#64748B]">
                                    #{player.jersey_number}
                                  </span>
                                )}
                              </h3>
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[10px] font-black uppercase ${
                                  regStatus === "APPROVED"
                                    ? "border-[#059669]/50 bg-[#059669]/15 text-[#059669]"
                                    : regStatus === "REJECTED"
                                      ? "border-[#DC2626]/50 bg-[#DC2626]/15 text-[#DC2626]"
                                      : "border-[#EA580C]/60 bg-[#EA580C]/15 text-[#EA580C]"
                                }`}
                              >
                                {regStatus}
                              </span>
                            </div>

                            <p className="text-xs text-[#334155]">
                              <strong className="text-[#1D4ED8]">
                                {player.role.replace("_", " ")}
                              </strong>{" "}
                              · {player.batting_style} · {player.bowling_style}
                            </p>

                            <p className="text-[11px] text-[#64748B]">
                              {player.nationality}
                              {player.age ? ` · Age ${player.age}` : ""}
                              {player.contact_phone ? ` · ${player.contact_phone}` : ""}
                              {player.contact_email ? ` · ${player.contact_email}` : ""}
                            </p>

                            {player.stats_summary && (
                              <p className="mt-1.5 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-2 text-xs leading-relaxed text-[#334155]">
                                {player.stats_summary}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-end justify-between gap-2 border-t border-[#E2E8F0] pt-3">
                          <div className="w-40">
                            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                              Auction Base Price (₹)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step={50000}
                              value={priceInput}
                              onChange={(e) =>
                                setRegBasePrices((prev) => ({
                                  ...prev,
                                  [player.id]: e.target.value,
                                }))
                              }
                              className="broadcast-input py-1.5 font-mono text-xs"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleReviewRegistration(player, "APPROVED")
                              }
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md bg-[#047857] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#065F46] disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>
                                {regStatus === "APPROVED"
                                  ? "Update Base Price"
                                  : "Approve"}
                              </span>
                            </button>
                            {regStatus !== "REJECTED" && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleReviewRegistration(player, "REJECTED")
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-[#DC2626]/50 bg-[#DC2626]/15 px-3 py-2 text-xs font-bold text-[#DC2626] transition hover:bg-[#DC2626]/25 disabled:opacity-50"
                              >
                                <X className="h-3.5 w-3.5" />
                                <span>Reject</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDeletePlayer(player)}
                              className="broadcast-btn-danger px-2.5 py-2 text-xs"
                              title={`Delete ${player.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })()}

        {/* TAB 1: TEAMS & CREDENTIALS */}
        {activeTab === "teams" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Create Team + Credentials */}
            <form
              onSubmit={handleCreateTeam}
              className="broadcast-card space-y-3.5 p-5 lg:col-span-5"
            >
              <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                <h2 className="text-sm font-black uppercase tracking-wider text-[#0F172A]">
                  Register Franchise &amp; Login
                </h2>
                <span className="font-mono text-xs text-[#1D4ED8]">
                  {data.teams.length}/{data.config.max_teams} slots
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-[#64748B]">
                    Team Name
                  </label>
                  <input
                    required
                    value={tName}
                    onChange={(e) => setTName(e.target.value)}
                    placeholder="Hyderabad Titans"
                    className="broadcast-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#64748B]">
                    Code
                  </label>
                  <input
                    required
                    maxLength={6}
                    value={tCode}
                    onChange={(e) => setTCode(e.target.value.toUpperCase())}
                    placeholder="HT"
                    className="broadcast-input font-mono uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#64748B]">
                    Team Principal
                  </label>
                  <input
                    required
                    value={tPrincipal}
                    onChange={(e) => setTPrincipal(e.target.value)}
                    placeholder="Kavya Reddy"
                    className="broadcast-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-[#64748B]">
                    Principal Email
                  </label>
                  <input
                    type="email"
                    value={tPrincipalEmail}
                    onChange={(e) => setTPrincipalEmail(e.target.value)}
                    placeholder="principal@team.in"
                    className="broadcast-input"
                  />
                </div>
              </div>

              {/* Team Logo Upload */}
              <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-3">
                <label className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Team Logo (JPG, PNG, or WebP · Max 5 MB)
                </label>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <TeamLogo
                      name={tName || "Team"}
                      shortCode={tCode || "TM"}
                      logoUrl={tLogoUrl}
                      primaryColor="#1D4ED8"
                      size="lg"
                    />
                    <div className="min-w-0 text-xs">
                      <p className="truncate font-semibold text-[#0F172A]">
                        {tLogoUploading
                          ? "Uploading team logo..."
                          : tLogoUrl
                            ? "Logo uploaded"
                            : "Optional franchise crest"}
                      </p>
                      <p className="text-[11px] text-[#64748B]">
                        Shown on Dashboard, Live Match, Auction &amp; Team Portal
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleNewTeamLogoChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={tLogoUploading}
                      onClick={() => logoInputRef.current?.click()}
                      className="broadcast-btn-secondary px-2.5 py-1.5 text-xs"
                    >
                      {tLogoUploading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      <span>{tLogoUrl ? "Change" : "Upload"}</span>
                    </button>
                    {tLogoUrl && (
                      <button
                        type="button"
                        onClick={() => setTLogoUrl("")}
                        className="broadcast-btn-danger px-2 py-1.5 text-xs"
                        title="Remove logo"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#64748B]">
                  Auction Purse Limit (₹)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  value={tPurse}
                  onChange={(e) => setTPurse(Number(e.target.value))}
                  className="broadcast-input font-mono"
                />
              </div>

              <div className="rounded-xl border border-[#1D4ED8]/35 bg-[#1D4ED8]/10 p-3 space-y-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#1D4ED8]">
                  Dedicated Team Portal Credentials (bcryptjs cost=12)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    value={tUsername}
                    onChange={(e) => setTUsername(e.target.value)}
                    placeholder="team_ht"
                    className="broadcast-input text-xs"
                  />
                  <input
                    type="email"
                    required
                    value={tLoginEmail}
                    onChange={(e) => setTLoginEmail(e.target.value)}
                    placeholder="portal@ht.in"
                    className="broadcast-input text-xs"
                  />
                </div>
                <input
                  type="password"
                  required
                  value={tPassword}
                  onChange={(e) => setTPassword(e.target.value)}
                  placeholder="Strong password (min 8 chars, Aa1)"
                  className="broadcast-input text-xs"
                />
              </div>

              <DataUsageDisclosure variant="team-onboarding" />

              <button
                type="submit"
                disabled={busy}
                className="broadcast-btn-primary w-full"
              >
                <Plus className="h-4 w-4" />
                <span>Create Team &amp; Hash Credentials</span>
              </button>
            </form>

            {/* Existing Teams Management */}
            <div className="broadcast-card p-5 lg:col-span-7">
              <h2 className="border-b border-[#E2E8F0] pb-3 text-sm font-black uppercase tracking-wider text-[#0F172A]">
                Registered Franchises ({data.teams.length})
              </h2>
              <div className="mt-4 space-y-3">
                {data.teams.length === 0 && (
                  <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-6 text-center text-xs text-[#64748B]">
                    No teams registered yet. Use the form on the left to register your first franchise.
                  </div>
                )}
                {data.teams.map((team) => {
                  const account = data.teamAccounts.find(
                    (u) => u.team_id === team.id
                  );
                  const teamPlayers = data.players.filter(
                    (p) => p.team_id === team.id
                  );
                  return (
                    <div
                      key={team.id}
                      className="broadcast-panel space-y-3 p-4"
                    >
                      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                        <div className="flex items-start gap-3">
                          <TeamLogo
                            name={team.name}
                            shortCode={team.short_code}
                            logoUrl={team.logo_url}
                            primaryColor={team.primary_color}
                            size="lg"
                          />
                          <div>
                            <p className="text-sm font-black text-[#0F172A]">
                              {team.name}
                            </p>
                            <p className="text-xs text-[#64748B]">
                              Principal:{" "}
                              <span className="text-[#0F172A]">
                                {team.principal_name || "Unassigned"}
                              </span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#64748B]">
                              Login:{" "}
                              <code className="font-mono text-[#1D4ED8]">
                                {account?.username || "none"}
                              </code>{" "}
                              · Purse Left:{" "}
                              <strong className="font-mono text-[#059669]">
                                {formatCurrencyINR(team.purse_remaining)}
                              </strong>{" "}
                              / {formatCurrencyINR(team.purse_limit)}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <label className="broadcast-btn-secondary cursor-pointer px-2.5 py-1.5 text-xs">
                            <ImagePlus className="h-3.5 w-3.5" />
                            <span>Logo</span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                if (file) {
                                  void handleReplaceExistingTeamLogo(
                                    team.id,
                                    team.name,
                                    file
                                  );
                                }
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              const nextPurse = prompt(
                                `Set new remaining purse (₹) for ${team.name}:`,
                                String(team.purse_remaining)
                              );
                              if (nextPurse && !Number.isNaN(Number(nextPurse))) {
                                handleUpdateTeamPurseOrPrincipal(team.id, {
                                  purse_remaining: Number(nextPurse),
                                });
                              }
                            }}
                            className="broadcast-btn-secondary px-2.5 py-1.5 text-xs"
                          >
                            Edit Purse
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const newPw = prompt(
                                `Reset portal password for ${team.name} (${account?.username}) [min 8 chars, Aa1]:`
                              );
                              if (newPw) {
                                handleUpdateTeamPurseOrPrincipal(team.id, {
                                  new_login_password: newPw,
                                });
                              }
                            }}
                            className="broadcast-btn-secondary px-2.5 py-1.5 text-xs"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            Reset Password
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTeam(team.id, team.name)}
                            className="broadcast-btn-danger px-2.5 py-1.5 text-xs"
                            title={`Delete ${team.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Team Squad Roster with Per-Player Remove Action */}
                      <div className="border-t border-[#E2E8F0] pt-3">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                            Assigned Squad ({teamPlayers.length})
                          </span>
                        </div>
                        {teamPlayers.length === 0 ? (
                          <p className="text-[11px] text-[#64748B]">
                            No players currently assigned to {team.name}.
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {teamPlayers.map((player) => {
                              const paid = Math.max(
                                0,
                                player.sold_price || player.auction_price || 0
                              );
                              return (
                                <div
                                  key={player.id}
                                  className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] px-3 py-2"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-[#0F172A]">
                                      {player.name}
                                      {player.jersey_number !== null && (
                                        <span className="ml-1.5 font-mono text-[10px] text-[#64748B]">
                                          #{player.jersey_number}
                                        </span>
                                      )}
                                    </p>
                                    <p className="text-[10px] text-[#64748B]">
                                      {player.role.replace("_", " ")}
                                      {paid > 0
                                        ? ` · ${formatCurrencyINR(paid)}`
                                        : ""}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      handleRemovePlayerFromTeam(player, team.name)
                                    }
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#DC2626]/45 bg-[#DC2626]/10 px-2 py-1 text-[11px] font-semibold text-[#DC2626] transition hover:bg-[#DC2626]/25 disabled:opacity-50"
                                    title={`Remove ${player.name} from ${team.name}`}
                                  >
                                    <UserMinus className="h-3 w-3" />
                                    <span>Remove</span>
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: CONTROLLERS & SCHEDULE */}
        {activeTab === "controllers" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Create Match Controller */}
            <div className="space-y-6 lg:col-span-5">
              <form
                onSubmit={handleCreateController}
                className="broadcast-card space-y-3 p-5"
              >
                <div className="border-b border-[#E2E8F0] pb-2.5">
                  <h2 className="text-sm font-black uppercase tracking-wider text-[#0F172A]">
                    Create Match Referee / Controller
                  </h2>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">
                    Choose Referee or Controller designation, then assign them to a scheduled fixture.
                  </p>
                </div>
                <div>
                  <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                    Account Type
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-1">
                    <button
                      type="button"
                      onClick={() => setCDesignation("REFEREE")}
                      className={`rounded-md py-1.5 text-xs font-bold transition ${
                        cDesignation === "REFEREE"
                          ? "bg-[#1D4ED8] text-white shadow-[0_2px_8px_rgba(29,78,216,0.22)]"
                          : "text-[#64748B] hover:text-[#0F172A]"
                      }`}
                    >
                      Match Referee
                    </button>
                    <button
                      type="button"
                      onClick={() => setCDesignation("CONTROLLER")}
                      className={`rounded-md py-1.5 text-xs font-bold transition ${
                        cDesignation === "CONTROLLER"
                          ? "bg-[#1D4ED8] text-white shadow-[0_2px_8px_rgba(29,78,216,0.22)]"
                          : "text-[#64748B] hover:text-[#0F172A]"
                      }`}
                    >
                      Match Controller
                    </button>
                  </div>
                </div>
                <input
                  required
                  value={cName}
                  onChange={(e) => setCName(e.target.value)}
                  placeholder="Full Name (e.g. Sanjay Rao)"
                  className="broadcast-input"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    required
                    value={cUsername}
                    onChange={(e) => setCUsername(e.target.value)}
                    placeholder={cDesignation === "REFEREE" ? "ref_sanjay" : "ctrl_sanjay"}
                    className="broadcast-input"
                  />
                  <input
                    type="email"
                    required
                    value={cEmail}
                    onChange={(e) => setCEmail(e.target.value)}
                    placeholder="sanjay@cricscore.gg"
                    className="broadcast-input"
                  />
                </div>
                <input
                  type="password"
                  required
                  value={cPassword}
                  onChange={(e) => setCPassword(e.target.value)}
                  placeholder="Password (min 8 chars, Aa1)"
                  className="broadcast-input"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="broadcast-btn-primary w-full"
                >
                  <Plus className="h-4 w-4" />
                  <span>
                    {cDesignation === "REFEREE"
                      ? "Create Match Referee Account"
                      : "Create Match Controller Account"}
                  </span>
                </button>
              </form>

              {/* Schedule Match */}
              <form
                onSubmit={handleCreateMatch}
                className="broadcast-card space-y-3 p-5"
              >
                <h2 className="border-b border-[#E2E8F0] pb-2.5 text-sm font-black uppercase tracking-wider text-[#0F172A]">
                  Schedule New Fixture
                </h2>
                <input
                  required
                  value={mTitle}
                  onChange={(e) => setMTitle(e.target.value)}
                  placeholder="Match 7 · Qualifier 1"
                  className="broadcast-input"
                />
                <input
                  required
                  value={mVenue}
                  onChange={(e) => setMVenue(e.target.value)}
                  placeholder="Narendra Modi Stadium, Ahmedabad"
                  className="broadcast-input"
                />
                <input
                  type="datetime-local"
                  required
                  value={mDate}
                  onChange={(e) => setMDate(e.target.value)}
                  className="broadcast-input"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={
                      mTeamA && data.teams.some((t) => t.id === mTeamA)
                        ? mTeamA
                        : data.teams[0]?.id || ""
                    }
                    onChange={(e) => setMTeamA(e.target.value)}
                    className="broadcast-input text-xs"
                  >
                    {data.teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        Team A: {t.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={
                      mTeamB &&
                      data.teams.some((t) => t.id === mTeamB) &&
                      mTeamB !== (mTeamA || data.teams[0]?.id)
                        ? mTeamB
                        : data.teams.find(
                            (t) => t.id !== (mTeamA || data.teams[0]?.id)
                          )?.id || ""
                    }
                    onChange={(e) => setMTeamB(e.target.value)}
                    className="broadcast-input text-xs"
                  >
                    {data.teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        Team B: {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <select
                  value={mController}
                  onChange={(e) => setMController(e.target.value)}
                  className="broadcast-input text-xs"
                >
                  <option value="">-- Assign Match Referee (Optional) --</option>
                  {data.controllers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.display_name} (@{c.username})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="broadcast-btn-primary w-full"
                >
                  <CalendarPlus className="h-4 w-4" />
                  <span>Schedule Match</span>
                </button>
              </form>
            </div>

            {/* Match Referees & Fixture Assignments */}
            <div className="space-y-6 lg:col-span-7">
              <div className="broadcast-card space-y-3 p-5">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                  <h2 className="text-sm font-black uppercase tracking-wider text-[#0F172A]">
                    Match Referees &amp; Controllers
                  </h2>
                  <span className="text-xs text-[#64748B]">
                    {data.controllers.length} Registered
                  </span>
                </div>

                {data.controllers.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-4 text-center text-xs text-[#64748B]">
                    No match referees or controllers created yet. Create an account on the left before assigning a match.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {data.controllers.map((c) => (
                      <div
                        key={c.id}
                        className="broadcast-panel flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#0F172A]">
                            {c.display_name}
                          </p>
                          <p className="truncate font-mono text-[11px] text-[#64748B]">
                            @{c.username} · {c.email}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDeleteController(c.id, c.username)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#DC2626]/40 bg-[#DC2626]/10 px-2.5 py-1 text-[11px] font-semibold text-[#DC2626] transition hover:bg-[#DC2626]/20 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="broadcast-card space-y-4 p-5">
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                  <h2 className="text-sm font-black uppercase tracking-wider text-[#0F172A]">
                    Fixture Assignments &amp; Result Overrides
                  </h2>
                  <span className="text-xs text-[#64748B]">
                    {data.matches.length} Fixtures
                  </span>
                </div>

                {data.matches.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-4 text-center text-xs text-[#64748B]">
                    No matches scheduled yet. Schedule a fixture on the left once teams are registered.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {data.matches.map((m) => {
                      const tA = teamMap.get(m.team_a_id);
                      const tB = teamMap.get(m.team_b_id);
                      return (
                        <div
                          key={m.id}
                          className="broadcast-panel space-y-3 p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-xs font-black text-[#0F172A]">
                                {m.title} ·{" "}
                                <span className="text-[#1D4ED8]">
                                  {tA?.short_code} vs {tB?.short_code}
                                </span>
                              </p>
                              <p className="text-[11px] text-[#64748B]">
                                {m.venue} · Status:{" "}
                                <strong className="text-[#EA580C]">{m.status}</strong>
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <select
                                aria-label="Assign match referee"
                                value={m.controller_user_id || ""}
                                onChange={(e) =>
                                  handleAssignController(m.id, e.target.value)
                                }
                                className="broadcast-input w-auto py-1.5 text-xs"
                              >
                                <option value="">Unassigned</option>
                                {data.controllers.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.username} ({c.display_name})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => {
                                  const winner = prompt(
                                    `Override Winner: enter "${tA?.short_code}" for ${tA?.name}, "${tB?.short_code}" for ${tB?.name}, or leave blank for Tie:`
                                  );
                                  if (winner === null) return;
                                  const winnerId =
                                    winner.toUpperCase() === tA?.short_code
                                      ? tA.id
                                      : winner.toUpperCase() === tB?.short_code
                                        ? tB.id
                                        : null;
                                  const summary =
                                    prompt(
                                      "Result summary:",
                                      winnerId
                                        ? `${teamMap.get(winnerId)?.name} won (Admin Override)`
                                        : "Match Tied (Admin Override)"
                                    ) || "";
                                  handleMatchOverride(m.id, {
                                    status: "COMPLETED",
                                    winner_team_id: winnerId,
                                    result_summary: summary,
                                  });
                                }}
                                className="broadcast-btn-secondary px-2.5 py-1.5 text-xs"
                              >
                                Override Result
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: LIVE AUCTION CONTROL & PLAYER OVERRIDES */}
        {activeTab === "overrides" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Auction Gavel Console */}
            <div className="space-y-6 lg:col-span-5">
              <div className="broadcast-card space-y-4 p-5">
                <h2 className="border-b border-[#E2E8F0] pb-2.5 text-sm font-black uppercase tracking-wider text-[#EA580C]">
                  Live Auction Gavel Controls
                </h2>
                {activeAuctionPlayer ? (
                  <div className="rounded-xl border border-[#EA580C]/40 bg-[#EA580C]/10 p-4">
                    <p className="text-[11px] font-bold uppercase text-[#EA580C]">
                      Currently On Block
                    </p>
                    <p className="mt-1 text-lg font-black text-[#0F172A]">
                      {activeAuctionPlayer.name}
                    </p>
                    <p className="text-xs text-[#334155]">
                      Base: {formatCurrencyINR(activeAuctionPlayer.base_price)}
                    </p>
                    <div className="mt-3 flex gap-2">
                      <button
                        disabled={busy}
                        onClick={() =>
                          handleAuctionAdmin({
                            action: "FINALIZE",
                            playerId: activeAuctionPlayer.id,
                            outcome: "SOLD",
                          })
                        }
                        className="broadcast-btn-primary flex-1 bg-[#059669] hover:bg-[#059669]"
                      >
                        HAMMER SOLD
                      </button>
                      <button
                        disabled={busy}
                        onClick={() =>
                          handleAuctionAdmin({
                            action: "FINALIZE",
                            playerId: activeAuctionPlayer.id,
                            outcome: "UNSOLD",
                          })
                        }
                        className="broadcast-btn-danger"
                      >
                        UNSOLD
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#64748B]">
                    Select any POOL or UNSOLD player below to put on the auction block.
                  </p>
                )}

                {/* Add New Player */}
                <form onSubmit={handleCreatePlayer} className="space-y-2.5 pt-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#334155]">
                    Add Player to Pool / Squad
                  </p>
                  <input
                    required
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="Player Name (e.g. Mitchell Starc)"
                    className="broadcast-input"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={pRole}
                      onChange={(e) => setPRole(e.target.value as PlayerRole)}
                      className="broadcast-input text-xs"
                    >
                      <option value="BATTER">BATTER</option>
                      <option value="BOWLER">BOWLER</option>
                      <option value="ALL_ROUNDER">ALL ROUNDER</option>
                      <option value="WICKET_KEEPER">WICKET KEEPER</option>
                    </select>
                    <select
                      value={pTeamId}
                      onChange={(e) => setPTeamId(e.target.value)}
                      className="broadcast-input text-xs"
                    >
                      <option value="">Auction Pool (Unassigned)</option>
                      {data.teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          Assign to {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      value={pJersey}
                      onChange={(e) => setPJersey(e.target.value)}
                      placeholder="Jersey #"
                      className="broadcast-input font-mono text-xs"
                    />
                    <input
                      type="number"
                      value={pBasePrice}
                      onChange={(e) => setPBasePrice(e.target.value)}
                      placeholder="Base Price (₹)"
                      className="broadcast-input font-mono text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="broadcast-btn-primary w-full"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Player Record</span>
                  </button>
                </form>
              </div>
            </div>

            {/* Player Database Override Table */}
            <div className="broadcast-card p-5 lg:col-span-7">
              <h2 className="border-b border-[#E2E8F0] pb-3 text-sm font-black uppercase tracking-wider text-[#0F172A]">
                All Players: Auction &amp; Stat Override Controls ({data.players.length})
              </h2>
              <div className="mt-3 max-h-[540px] space-y-2 overflow-y-auto pr-1">
                {data.players.map((p) => {
                  const pTeam = p.team_id ? teamMap.get(p.team_id) : null;
                  return (
                    <div
                      key={p.id}
                      className="broadcast-panel flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#0F172A]">
                          {p.name}{" "}
                          <span className="font-mono text-[#64748B]">
                            #{p.jersey_number ?? "--"}
                          </span>
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {pTeam?.name || "Auction Pool"} · {p.role.replace("_", " ")} ·{" "}
                          <span className="font-semibold text-[#EA580C]">
                            {p.auction_status}
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {p.team_id && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              handleRemovePlayerFromTeam(p, pTeam?.name)
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[#DC2626]/45 bg-[#DC2626]/10 px-2.5 py-1 text-[11px] font-bold text-[#DC2626] transition hover:bg-[#DC2626]/25 disabled:opacity-50"
                          >
                            <UserMinus className="h-3 w-3" />
                            <span>Remove from Team</span>
                          </button>
                        )}
                        {p.auction_status !== "ON_BLOCK" &&
                          p.auction_status !== "SOLD" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                handleAuctionAdmin({
                                  action: "PUT_ON_BLOCK",
                                  playerId: p.id,
                                })
                              }
                              className="rounded-md border border-[#EA580C]/40 bg-[#EA580C]/10 px-2.5 py-1 text-[11px] font-bold text-[#EA580C] hover:bg-[#EA580C]/10"
                            >
                              Put On Block
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={async () => {
                            const runs = prompt(
                              `Override total runs for ${p.name}:`,
                              String(p.runs_scored)
                            );
                            if (runs === null) return;
                            const wkts = prompt(
                              `Override total wickets for ${p.name}:`,
                              String(p.wickets_taken)
                            );
                            if (wkts === null) return;
                            try {
                              const res = await apiFetch(OP_ADMIN_PLAYER, {
                                id: p.id,
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  runs_scored: Number(runs) || 0,
                                  wickets_taken: Number(wkts) || 0,
                                }),
                              });
                              if (!res.ok) throw new Error("Failed to override stats.");
                              notify("ok", `Updated stats for ${p.name}.`);
                              await refreshAdmin();
                            } catch (err) {
                              notify(
                                "err",
                                err instanceof Error
                                  ? err.message
                                  : "Stat update failed."
                              );
                            }
                          }}
                          className="broadcast-btn-secondary px-2.5 py-1 text-[11px]"
                        >
                          Edit Stats
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDeletePlayer(p)}
                          className="broadcast-btn-danger px-2 py-1 text-[11px]"
                          title={`Delete ${p.name}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: TOURNAMENT DESK MESSAGES INBOX */}
        {activeTab === "messages" && (
          <section className="broadcast-card space-y-5 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
              <div>
                <h2 className="font-display text-base font-bold uppercase tracking-wider text-[#0F172A]">
                  Tournament Desk Messages ({(data.contactMessages || []).length})
                </h2>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  All inquiries submitted via the /contact form appear here in real time.
                </p>
              </div>
            </div>

            {(!data.contactMessages || data.contactMessages.length === 0) ? (
              <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-8 text-center text-xs text-[#64748B]">
                No messages received yet. Submissions from{" "}
                <code className="font-mono text-[#1D4ED8]">/contact</code> will appear here automatically.
              </div>
            ) : (
              <div className="space-y-4">
                {data.contactMessages.map((msg) => {
                  const currentStatus = msgStatuses[msg.id] ?? msg.status ?? "OPEN";
                  const currentReply = msgReplies[msg.id] ?? msg.admin_reply ?? "";
                  const savedStatus = msg.status ?? "OPEN";
                  const statusStyle =
                    savedStatus === "RESOLVED"
                      ? "border-[#059669]/40 bg-[#059669]/10 text-[#059669]"
                      : savedStatus === "IN_PROGRESS"
                        ? "border-[#1D4ED8]/40 bg-[#1D4ED8]/10 text-[#1D4ED8]"
                        : "border-[#EA580C]/40 bg-[#EA580C]/10 text-[#EA580C]";

                  return (
                    <article
                      key={msg.id}
                      className="broadcast-panel space-y-3.5 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-[#1D4ED8]/20 border border-[#1D4ED8]/50 px-2 py-0.5 font-mono text-[10px] font-bold text-[#1D4ED8]">
                              {msg.ticket_code}
                            </span>
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${statusStyle}`}
                            >
                              {savedStatus.replace("_", " ")}
                            </span>
                            <span className="rounded border border-[#E2E8F0] bg-[#EEF2F7] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#334155]">
                              {msg.category.replace(/_/g, " ")}
                            </span>
                            <span className="font-mono text-[11px] text-[#64748B]">
                              {formatDateTimeIST(msg.created_at)}
                            </span>
                          </div>
                          <h3 className="font-display text-base font-bold text-[#0F172A]">
                            {msg.subject}
                          </h3>
                          <p className="text-xs text-[#64748B]">
                            From:{" "}
                            <strong className="text-[#0F172A]">{msg.name}</strong>{" "}
                            (
                            <a
                              href={`mailto:${msg.email}`}
                              className="font-mono text-[#1D4ED8] hover:underline"
                            >
                              {msg.email}
                            </a>
                            )
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <a
                            href={`mailto:${msg.email}?subject=${encodeURIComponent(
                              `Re: [${msg.ticket_code}] ${msg.subject}`
                            )}`}
                            className="broadcast-btn-secondary px-3 py-1.5 text-xs"
                          >
                            <Mail className="h-3.5 w-3.5" />
                            <span>Email</span>
                          </a>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDeleteMessage(msg)}
                            className="broadcast-btn-danger px-2.5 py-1.5 text-xs"
                            title={`Delete ${msg.ticket_code}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="whitespace-pre-wrap rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-3 text-xs leading-relaxed text-[#0F172A]">
                        {msg.message}
                      </p>

                      {/* Inline Ticket Status & Official Response Editor */}
                      <div className="space-y-2.5 border-t border-[#E2E8F0] pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                            Official Response &amp; Progress (Visible on /contact tracker)
                          </label>
                          <div className="flex items-center gap-2">
                            <select
                              value={currentStatus}
                              onChange={(e) =>
                                setMsgStatuses((prev) => ({
                                  ...prev,
                                  [msg.id]: e.target.value as ContactTicketStatus,
                                }))
                              }
                              className="broadcast-input w-auto py-1.5 text-xs font-bold"
                            >
                              <option value="OPEN">OPEN</option>
                              <option value="IN_PROGRESS">IN PROGRESS</option>
                              <option value="RESOLVED">RESOLVED</option>
                            </select>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleUpdateMessage(msg)}
                              className="broadcast-btn-primary py-1.5 px-3 text-xs"
                            >
                              <Save className="h-3.5 w-3.5" />
                              <span>Save Update</span>
                            </button>
                          </div>
                        </div>
                        <textarea
                          rows={2}
                          value={currentReply}
                          onChange={(e) =>
                            setMsgReplies((prev) => ({
                              ...prev,
                              [msg.id]: e.target.value,
                            }))
                          }
                          placeholder="Write an official response for the user to see when they check their ticket progress..."
                          className="broadcast-input text-xs"
                        />
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 5: WHATSAPP COMMUNITY ALERTS (MANUAL QUEUE & ONE-CLICK SHARE) */}
        {activeTab === "whatsapp" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Configuration & On-Demand Generator */}
            <div className="space-y-6 lg:col-span-5">
              <form
                onSubmit={handleSaveWhatsAppConfig}
                className="broadcast-card space-y-4 p-5"
              >
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                  <div>
                    <h2 className="text-sm font-black uppercase tracking-wider text-[#0F172A]">
                      WhatsApp Community Alerts
                    </h2>
                    <p className="mt-0.5 text-[11px] text-[#64748B]">
                      Auto-queue alerts for fixtures, toss, results, and match breaks.
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-[#0F172A]">
                    <input
                      type="checkbox"
                      checked={waEnabled}
                      onChange={(e) => setWaEnabled(e.target.checked)}
                      className="h-4 w-4 accent-[#059669]"
                    />
                    <span>{waEnabled ? "Active" : "Paused"}</span>
                  </label>
                </div>

                <div className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-3.5 text-xs text-[#0F172A]">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                    Auto-Queue Triggers
                  </p>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={waNotifyNext}
                      onChange={(e) => setWaNotifyNext(e.target.checked)}
                      className="h-4 w-4 accent-[#1D4ED8]"
                    />
                    <span>Next Match Scheduled</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={waNotifyToss}
                      onChange={(e) => setWaNotifyToss(e.target.checked)}
                      className="h-4 w-4 accent-[#1D4ED8]"
                    />
                    <span>Toss Result</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={waNotifyComplete}
                      onChange={(e) => setWaNotifyComplete(e.target.checked)}
                      className="h-4 w-4 accent-[#1D4ED8]"
                    />
                    <span>Match Completed &amp; Man of the Match</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={waIncludeUpNext}
                      onChange={(e) => setWaIncludeUpNext(e.target.checked)}
                      className="h-4 w-4 accent-[#059669]"
                    />
                    <span>Include Up Next Match in Result Alert</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="broadcast-btn-primary w-full"
                >
                  <Save className="h-4 w-4" />
                  <span>Save Alert Settings</span>
                </button>
              </form>

              {/* Break Announcements: Break, Tea Break & Lunch Break */}
              <div className="broadcast-card space-y-3 p-5">
                <div className="border-b border-[#E2E8F0] pb-2.5">
                  <h3 className="text-xs font-black uppercase tracking-wider text-[#0F172A]">
                    Break Alerts
                  </h3>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">
                    Queue a Break, Tea Break, or Lunch Break notice for the WhatsApp Community.
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase text-[#64748B]">
                    Resume Time / Note (Optional)
                  </label>
                  <input
                    value={waBreakNote}
                    onChange={(e) => setWaBreakNote(e.target.value)}
                    placeholder="e.g. Play resumes at 2:15 PM"
                    className="broadcast-input text-xs"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleWhatsAppAction(
                        {
                          action: "SEND_BREAK_ALERT",
                          breakType: "BREAK",
                          resumeNote: waBreakNote.trim() || undefined,
                        },
                        "Break alert added to the WhatsApp share queue."
                      )
                    }
                    className="rounded-lg border border-[#059669]/50 bg-[#059669]/10 px-2.5 py-2 text-xs font-bold text-[#059669] transition hover:bg-[#059669] hover:text-white disabled:opacity-50"
                  >
                    Break
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleWhatsAppAction(
                        {
                          action: "SEND_BREAK_ALERT",
                          breakType: "TEA_BREAK",
                          resumeNote: waBreakNote.trim() || undefined,
                        },
                        "Tea Break alert added to the WhatsApp share queue."
                      )
                    }
                    className="rounded-lg border border-[#EA580C]/50 bg-[#EA580C]/10 px-2.5 py-2 text-xs font-bold text-[#EA580C] transition hover:bg-[#EA580C] hover:text-white disabled:opacity-50"
                  >
                    Tea Break
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleWhatsAppAction(
                        {
                          action: "SEND_BREAK_ALERT",
                          breakType: "LUNCH_BREAK",
                          resumeNote: waBreakNote.trim() || undefined,
                        },
                        "Lunch Break alert added to the WhatsApp share queue."
                      )
                    }
                    className="rounded-lg border border-[#1D4ED8]/50 bg-[#1D4ED8]/10 px-2.5 py-2 text-xs font-bold text-[#1D4ED8] transition hover:bg-[#1D4ED8] hover:text-white disabled:opacity-50"
                  >
                    Lunch Break
                  </button>
                </div>
              </div>

              {/* On-Demand Match Alert Generator */}
              <div className="broadcast-card space-y-3 p-5">
                <h3 className="border-b border-[#E2E8F0] pb-2.5 text-xs font-black uppercase tracking-wider text-[#0F172A]">
                  Generate Match Alert On Demand
                </h3>
                {data.matches.length === 0 ? (
                  <p className="text-xs text-[#64748B]">
                    Schedule a match first to generate Next Match, Toss, or Result alerts.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    <select
                      value={waManualMatchId || data.matches[0]?.id || ""}
                      onChange={(e) => setWaManualMatchId(e.target.value)}
                      className="broadcast-input text-xs"
                    >
                      {data.matches.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title} ({teamMap.get(m.team_a_id)?.short_code} vs{" "}
                          {teamMap.get(m.team_b_id)?.short_code} · {m.status})
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "NEXT_MATCH", label: "Next Match" },
                          { id: "TOSS_RESULT", label: "Toss Result" },
                          { id: "MATCH_COMPLETED", label: "Result + MOTM" },
                        ] as const
                      ).map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => setWaManualEvent(ev.id)}
                          className={`rounded-lg border py-2 text-[11px] font-bold transition ${
                            waManualEvent === ev.id
                              ? "border-[#1D4ED8] bg-[#1D4ED8]/20 text-[#0F172A]"
                              : "border-[#E2E8F0] bg-[#EEF2F7] text-[#64748B] hover:text-[#0F172A]"
                          }`}
                        >
                          {ev.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleWhatsAppAction(
                          {
                            action: "SEND_MATCH_ALERT",
                            matchId: waManualMatchId || data.matches[0].id,
                            eventType: waManualEvent,
                          },
                          "Match alert queued and ready to share on WhatsApp."
                        )
                      }
                      className="broadcast-btn-primary w-full bg-[#059669] text-white hover:bg-[#047857]"
                    >
                      <Send className="h-4 w-4" />
                      <span>Add Alert to Share Queue</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Manual Queue & One-Click WhatsApp Share */}
            <div className="broadcast-card space-y-4 p-5 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
                <div>
                  <h2 className="text-sm font-black uppercase tracking-wider text-[#0F172A]">
                    WhatsApp Share Queue
                  </h2>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">
                    Every scheduled match, toss result, match outcome, and break announcement appears here ready for one-click WhatsApp sharing.
                  </p>
                </div>
                {(data.whatsappLogs || []).length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleWhatsAppAction(
                        { action: "CLEAR_LOGS" },
                        "WhatsApp share queue cleared."
                      )
                    }
                    className="broadcast-btn-secondary px-2.5 py-1.5 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Clear Queue</span>
                  </button>
                )}
              </div>

              {(data.whatsappLogs || []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-8 text-center text-xs text-[#64748B]">
                  No queued alerts yet. Queue a Tea Break, Lunch Break, or Match alert on the left, or schedule/update a match to generate ready-to-share WhatsApp messages here.
                </div>
              ) : (
                <div className="space-y-3">
                  {(data.whatsappLogs || []).map((log) => (
                    <div
                      key={log.id}
                      className="broadcast-panel space-y-2.5 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-[#1D4ED8]/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#1D4ED8]">
                            {log.event_type.replace(/_/g, " ")}
                          </span>
                          <span className="rounded bg-[#059669]/20 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#059669]">
                            READY TO SHARE
                          </span>
                          <span className="text-xs font-bold text-[#0F172A]">
                            {log.headline}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-[#64748B]">
                          {formatDateTimeIST(log.created_at, { short: true })}
                        </span>
                      </div>

                      <pre className="whitespace-pre-wrap rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-3 font-sans text-xs leading-relaxed text-[#0F172A]">
                        {log.message_text}
                      </pre>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleCopyAlertText(log.id, log.message_text)}
                          className="broadcast-btn-secondary px-2.5 py-1.5 text-xs"
                        >
                          {copiedAlertId === log.id ? (
                            <Check className="h-3.5 w-3.5 text-[#059669]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {copiedAlertId === log.id ? "Copied" : "Copy Message"}
                          </span>
                        </button>
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(log.message_text)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#059669]/50 bg-[#059669]/15 px-3 py-1.5 text-xs font-bold text-[#059669] transition hover:bg-[#059669] hover:text-white"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Share to WhatsApp</span>
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: TOURNAMENT CONFIG & ADMIN 2FA SECURITY */}
        {activeTab === "config" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleSaveConfig}
              className="broadcast-card space-y-4 p-5 lg:col-span-7"
            >
              <h2 className="border-b border-[#E2E8F0] pb-3 text-sm font-black uppercase tracking-wider text-[#0F172A]">
                Global Tournament Configuration
              </h2>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#64748B]">
                    Tournament Title
                  </label>
                  <input
                    value={cfgName}
                    onChange={(e) => setCfgName(e.target.value)}
                    className="broadcast-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#64748B]">
                    Season Label
                  </label>
                  <input
                    value={cfgSeason}
                    onChange={(e) => setCfgSeason(e.target.value)}
                    className="broadcast-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#64748B]">
                    Max Teams Allowed
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={32}
                    value={cfgMaxTeams}
                    onChange={(e) => setCfgMaxTeams(Number(e.target.value))}
                    className="broadcast-input font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#64748B]">
                    Overs / Innings
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={cfgOvers}
                    onChange={(e) => setCfgOvers(Number(e.target.value))}
                    className="broadcast-input font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#64748B]">
                    Default Purse (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={cfgPurse}
                    onChange={(e) => setCfgPurse(Number(e.target.value))}
                    className="broadcast-input font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#64748B]">
                  Official Tournament Rules
                </label>
                <textarea
                  rows={5}
                  value={cfgRules}
                  onChange={(e) => setCfgRules(e.target.value)}
                  className="broadcast-input"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs font-semibold text-[#0F172A]">
                <input
                  type="checkbox"
                  checked={cfgAuctionLive}
                  onChange={(e) => setCfgAuctionLive(e.target.checked)}
                  className="h-4 w-4 rounded border-[#E2E8F0] bg-[#EEF2F7] text-[#1D4ED8]"
                />
                <span>Live Auction Broadcast Active</span>
              </label>

              <button
                type="submit"
                disabled={busy}
                className="broadcast-btn-primary"
              >
                <Save className="h-4 w-4" />
                <span>Save Tournament Configuration</span>
              </button>
            </form>

            {/* Right Column: Change Admin Password & Admin 2FA Security Vault */}
            <div className="space-y-6 lg:col-span-5">
              {/* Change Admin Password Card */}
              <form
                onSubmit={handleChangeAdminPassword}
                className="broadcast-card space-y-3.5 p-5"
              >
                <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                  <h2 className="flex items-center gap-2 text-sm font-black uppercase tracking-wider text-[#0F172A]">
                    <Lock className="h-4 w-4 text-[#1D4ED8]" />
                    <span>Change Admin Password</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowAdminPw((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#EEF2F7] px-2 py-1 text-[11px] font-semibold text-[#334155] transition hover:text-[#0F172A]"
                  >
                    {showAdminPw ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5" />
                        <span>Hide</span>
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5" />
                        <span>Show</span>
                      </>
                    )}
                  </button>
                </div>

                <p className="text-xs text-[#64748B]">
                  Signed in as{" "}
                  <strong className="font-mono text-[#0F172A]">
                    {session.username}
                  </strong>
                  . Password must be at least 8 characters with uppercase,
                  lowercase, and a number.
                </p>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#64748B]">
                    Current Password
                  </label>
                  <input
                    type={showAdminPw ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={curAdminPw}
                    onChange={(e) => setCurAdminPw(e.target.value)}
                    placeholder="Enter current admin password"
                    className="broadcast-input text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#64748B]">
                    New Password
                  </label>
                  <input
                    type={showAdminPw ? "text" : "password"}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={newAdminPw}
                    onChange={(e) => setNewAdminPw(e.target.value)}
                    placeholder="Minimum 8 chars (A-Z, a-z, 0-9)"
                    className="broadcast-input text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#64748B]">
                    Confirm New Password
                  </label>
                  <input
                    type={showAdminPw ? "text" : "password"}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmAdminPw}
                    onChange={(e) => setConfirmAdminPw(e.target.value)}
                    placeholder="Re-enter new admin password"
                    className="broadcast-input text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#EA580C]">
                    6-Digit 2-Step Verification (TOTP) Code *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={adminTotpCode}
                    onChange={(e) =>
                      setAdminTotpCode(e.target.value.replace(/\D/g, ""))
                    }
                    placeholder="000000"
                    className="broadcast-input text-center font-mono text-base font-bold tracking-[0.35em]"
                  />
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    Updating the password invalidates all active Admin sessions
                    and requires signing in again.
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={pwSaving || adminTotpCode.trim().length !== 6}
                  className="broadcast-btn-primary w-full disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {pwSaving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <KeyRound className="h-4 w-4" />
                  )}
                  <span>
                    {pwSaving ? "Updating Password..." : "Update Admin Password"}
                  </span>
                </button>
              </form>

              {/* Admin 2FA Authenticator Card */}
              <div className="broadcast-card space-y-4 p-5">
                <h2 className="border-b border-[#E2E8F0] pb-3 text-sm font-black uppercase tracking-wider text-[#EA580C]">
                  Admin TOTP 2FA Security Vault
                </h2>
                <p className="text-xs leading-relaxed text-[#334155]">
                  All administrator sessions require bcryptjs password verification,
                  Cloudflare Turnstile human checks, 15-minute brute-force lockout
                  protection, and RFC 6238 TOTP Two-Factor Authentication.
                </p>

                <button
                  type="button"
                  onClick={handleLoadAdmin2FAQr}
                  className="broadcast-btn-secondary w-full"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>Reveal Authenticator QR &amp; Secret</span>
                </button>

                {qrInfo && (
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-4 text-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrInfo.qrDataUrl}
                      alt="Admin TOTP QR"
                      className="mx-auto h-44 w-44 rounded-lg bg-white p-2"
                    />
                    <p className="mt-2 font-mono text-xs text-[#EA580C]">
                      {qrInfo.secret}
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748B]">
                      Scan with Google Authenticator, Authy, or 1Password
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        </AdminTabPanel>
        )}
      </main>
      <Footer />
    </div>
  );
}

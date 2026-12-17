"use client";

import { useCallback, useRef, useState } from "react";
import {
  Bell,
  CalendarPlus,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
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
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
import { notifyLiveUpdate, useRealtimeSync } from "@/hooks/useRealtimeSync";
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

  // Admin Password Change Form
  const [curAdminPw, setCurAdminPw] = useState("");
  const [newAdminPw, setNewAdminPw] = useState("");
  const [confirmAdminPw, setConfirmAdminPw] = useState("");
  const [showAdminPw, setShowAdminPw] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);

  // WhatsApp Community Alerts State (Manual Queue & One-Click Share)
  const [waEnabled, setWaEnabled] = useState(initialData.whatsappConfig.enabled);
  const [waCommunityName, setWaCommunityName] = useState(
    initialData.whatsappConfig.community_name
  );
  const [waPublicUrl, setWaPublicUrl] = useState(
    initialData.whatsappConfig.public_live_url
  );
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

  const refreshAdmin = useCallback(async () => {
    try {
      const res = await apiFetch(OP_ADMIN_OVERVIEW, { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as AdminOverviewData;
        setData(next);
      }
    } catch {
      // ignore
    }
  }, []);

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
    setPwSaving(true);
    try {
      const res = await apiFetch(OP_ADMIN_PASSWORD, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: curAdminPw,
          newPassword: newAdminPw,
          confirmPassword: confirmAdminPw,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Password update failed.");
      setCurAdminPw("");
      setNewAdminPw("");
      setConfirmAdminPw("");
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
          community_name: waCommunityName,
          public_live_url: waPublicUrl,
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
      | { action: "TEST" }
      | {
          action: "SEND_MATCH_ALERT";
          matchId: string;
          eventType: "NEXT_MATCH" | "TOSS_RESULT" | "MATCH_COMPLETED";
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
          primary_color: "#2563EB",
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
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setCName("");
      setCUsername("");
      setCEmail("");
      setCPassword("");
      notify("ok", `Match Referee '${out.controller.username}' created.`);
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

  return (
    <div className="min-h-screen pb-16">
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

        {/* Admin Security Header & Clean Single-Row Tab Bar */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#F97316]/50 bg-[#F97316]/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#F97316]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  2FA Verified Admin Session
                </span>
              </div>
              <h1 className="mt-1.5 text-2xl font-black text-white sm:text-3xl">
                Admin Command Panel
              </h1>
            </div>
            <p className="text-xs text-slate-400">
              {data.teams.length} Teams · {data.players.length} Players · {data.matches.length} Matches
            </p>
          </div>

          <nav
            aria-label="Admin sections"
            className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#1F2937] bg-[#111827] p-1.5 sm:grid-cols-4 lg:grid-cols-7"
          >
            {(
              [
                {
                  id: "registrations",
                  label: "Registrations",
                  icon: ClipboardList,
                  badgeCount: data.players.filter(
                    (p) => p.registration_status === "PENDING"
                  ).length,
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
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2.5 text-xs font-bold whitespace-nowrap transition ${
                    isActive
                      ? "bg-[#2563EB] text-white shadow-glow"
                      : "text-slate-300 hover:bg-[#090D16] hover:text-white"
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? "text-white" : "text-slate-400"}`} />
                  <span>{tab.label}</span>
                  {tab.badgeCount > 0 && (
                    <span className="rounded bg-[#F97316] px-1.5 py-0.5 font-mono text-[10px] font-black leading-none text-slate-950">
                      {tab.badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {statusMessage && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold ${
              statusMessage.type === "ok"
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200"
                : "border-red-500/40 bg-red-500/15 text-red-200"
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
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2937] pb-4">
                <div>
                  <h2 className="font-display text-base font-bold uppercase tracking-wider text-white">
                    Player Auction Registration Queue
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Review incoming registrations from /register-player, inspect
                    uploaded photos, assign auction base prices, and approve
                    players into the live pool.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1 rounded-lg border border-[#1F2937] bg-[#090D16] p-1 text-xs font-bold">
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
                          ? "bg-[#2563EB] text-white"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredRegs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#1F2937] bg-[#090D16] p-8 text-center text-xs text-slate-400">
                  No player registrations in the {regFilter.toLowerCase()} queue.
                  Players can apply publicly at{" "}
                  <code className="font-mono text-[#2563EB]">/register-player</code>.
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
                                ? "#10B981"
                                : regStatus === "REJECTED"
                                  ? "#EF4444"
                                  : "#F97316"
                            }
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h3 className="truncate font-display text-base font-bold text-white">
                                {player.name}
                                {player.jersey_number !== null && (
                                  <span className="ml-1.5 font-mono text-xs text-slate-400">
                                    #{player.jersey_number}
                                  </span>
                                )}
                              </h3>
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[10px] font-black uppercase ${
                                  regStatus === "APPROVED"
                                    ? "border-[#10B981]/50 bg-[#10B981]/15 text-[#10B981]"
                                    : regStatus === "REJECTED"
                                      ? "border-[#EF4444]/50 bg-[#EF4444]/15 text-red-300"
                                      : "border-[#F97316]/60 bg-[#F97316]/15 text-[#F97316]"
                                }`}
                              >
                                {regStatus}
                              </span>
                            </div>

                            <p className="text-xs text-slate-300">
                              <strong className="text-[#2563EB]">
                                {player.role.replace("_", " ")}
                              </strong>{" "}
                              · {player.batting_style} · {player.bowling_style}
                            </p>

                            <p className="text-[11px] text-slate-400">
                              {player.nationality}
                              {player.age ? ` · Age ${player.age}` : ""}
                              {player.contact_phone ? ` · ${player.contact_phone}` : ""}
                              {player.contact_email ? ` · ${player.contact_email}` : ""}
                            </p>

                            {player.stats_summary && (
                              <p className="mt-1.5 rounded-lg border border-[#1F2937] bg-[#090D16] p-2 text-xs leading-relaxed text-slate-300">
                                {player.stats_summary}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-end justify-between gap-2 border-t border-[#1F2937] pt-3">
                          <div className="w-40">
                            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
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
                              className="inline-flex items-center gap-1 rounded-md bg-[#10B981] px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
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
                                className="inline-flex items-center gap-1 rounded-md border border-[#EF4444]/50 bg-[#EF4444]/15 px-3 py-2 text-xs font-bold text-red-200 transition hover:bg-[#EF4444]/25 disabled:opacity-50"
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
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h2 className="text-sm font-black uppercase tracking-wider text-white">
                  Register Franchise &amp; Login
                </h2>
                <span className="font-mono text-xs text-sky-300">
                  {data.teams.length}/{data.config.max_teams} slots
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">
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
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">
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
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">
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
                  <label className="mb-1 block text-[11px] font-semibold text-slate-400">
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
              <div className="rounded-xl border border-[#1F2937] bg-[#090D16] p-3">
                <label className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Team Logo (JPG, PNG, or WebP · Max 5 MB)
                </label>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <TeamLogo
                      name={tName || "Team"}
                      shortCode={tCode || "TM"}
                      logoUrl={tLogoUrl}
                      primaryColor="#2563EB"
                      size="lg"
                    />
                    <div className="min-w-0 text-xs">
                      <p className="truncate font-semibold text-white">
                        {tLogoUploading
                          ? "Uploading team logo..."
                          : tLogoUrl
                            ? "Logo uploaded"
                            : "Optional franchise crest"}
                      </p>
                      <p className="text-[11px] text-slate-400">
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
                <label className="mb-1 block text-[11px] font-semibold text-slate-400">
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

              <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-2.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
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
              <h2 className="border-b border-slate-800 pb-3 text-sm font-black uppercase tracking-wider text-white">
                Registered Franchises ({data.teams.length})
              </h2>
              <div className="mt-4 space-y-3">
                {data.teams.length === 0 && (
                  <div className="rounded-xl border border-dashed border-[#1F2937] bg-[#090D16] p-6 text-center text-xs text-slate-400">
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
                            <p className="text-sm font-black text-white">
                              {team.name}
                            </p>
                            <p className="text-xs text-slate-400">
                              Principal:{" "}
                              <span className="text-slate-200">
                                {team.principal_name || "Unassigned"}
                              </span>
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-400">
                              Login:{" "}
                              <code className="font-mono text-sky-300">
                                {account?.username || "none"}
                              </code>{" "}
                              · Purse Left:{" "}
                              <strong className="font-mono text-emerald-300">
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
                      <div className="border-t border-slate-800/80 pt-3">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                            Assigned Squad ({teamPlayers.length})
                          </span>
                        </div>
                        {teamPlayers.length === 0 ? (
                          <p className="text-[11px] text-slate-500">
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
                                  className="flex items-center justify-between gap-2 rounded-lg border border-[#1F2937] bg-[#090D16] px-3 py-2"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-white">
                                      {player.name}
                                      {player.jersey_number !== null && (
                                        <span className="ml-1.5 font-mono text-[10px] text-slate-400">
                                          #{player.jersey_number}
                                        </span>
                                      )}
                                    </p>
                                    <p className="text-[10px] text-slate-400">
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
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#EF4444]/45 bg-[#EF4444]/10 px-2 py-1 text-[11px] font-semibold text-red-200 transition hover:bg-[#EF4444]/25 disabled:opacity-50"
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
                <div className="border-b border-slate-800 pb-2.5">
                  <h2 className="text-sm font-black uppercase tracking-wider text-white">
                    Create Match Referee / Controller
                  </h2>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Create match referee credentials before a match starts, then assign them to a fixture.
                  </p>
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
                    placeholder="ref_sanjay"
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
                  <span>Create Match Referee Account</span>
                </button>
              </form>

              {/* Schedule Match */}
              <form
                onSubmit={handleCreateMatch}
                className="broadcast-card space-y-3 p-5"
              >
                <h2 className="border-b border-slate-800 pb-2.5 text-sm font-black uppercase tracking-wider text-white">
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
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <h2 className="text-sm font-black uppercase tracking-wider text-white">
                    Match Referees &amp; Controllers
                  </h2>
                  <span className="text-xs text-slate-400">
                    {data.controllers.length} Registered
                  </span>
                </div>

                {data.controllers.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-800 bg-[#090D16] p-4 text-center text-xs text-slate-400">
                    No match referees created yet. Create a Match Referee account on the left before the match.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {data.controllers.map((c) => (
                      <div
                        key={c.id}
                        className="broadcast-panel flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-white">
                            {c.display_name}
                          </p>
                          <p className="truncate font-mono text-[11px] text-slate-400">
                            @{c.username} · {c.email}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleDeleteController(c.id, c.username)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-2.5 py-1 text-[11px] font-semibold text-red-300 transition hover:bg-[#EF4444]/20 disabled:opacity-50"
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
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <h2 className="text-sm font-black uppercase tracking-wider text-white">
                    Fixture Assignments &amp; Result Overrides
                  </h2>
                  <span className="text-xs text-slate-400">
                    {data.matches.length} Fixtures
                  </span>
                </div>

                {data.matches.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-800 bg-[#090D16] p-4 text-center text-xs text-slate-400">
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
                              <p className="text-xs font-black text-white">
                                {m.title} ·{" "}
                                <span className="text-sky-300">
                                  {tA?.short_code} vs {tB?.short_code}
                                </span>
                              </p>
                              <p className="text-[11px] text-slate-400">
                                {m.venue} · Status:{" "}
                                <strong className="text-amber-300">{m.status}</strong>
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
                <h2 className="border-b border-slate-800 pb-2.5 text-sm font-black uppercase tracking-wider text-amber-300">
                  Live Auction Gavel Controls
                </h2>
                {activeAuctionPlayer ? (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                    <p className="text-[11px] font-bold uppercase text-amber-300">
                      Currently On Block
                    </p>
                    <p className="mt-1 text-lg font-black text-white">
                      {activeAuctionPlayer.name}
                    </p>
                    <p className="text-xs text-slate-300">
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
                        className="broadcast-btn-primary flex-1 bg-emerald-500 hover:bg-emerald-400"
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
                  <p className="text-xs text-slate-400">
                    Select any UPCOMING or UNSOLD player below to put on the auction block.
                  </p>
                )}

                {/* Add New Player */}
                <form onSubmit={handleCreatePlayer} className="space-y-2.5 pt-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-300">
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
              <h2 className="border-b border-slate-800 pb-3 text-sm font-black uppercase tracking-wider text-white">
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
                        <p className="font-bold text-white">
                          {p.name}{" "}
                          <span className="font-mono text-slate-400">
                            #{p.jersey_number ?? "--"}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {pTeam?.name || "Auction Pool"} · {p.role} ·{" "}
                          <span className="text-amber-300">{p.auction_status}</span> ·{" "}
                          {p.runs_scored}R / {p.wickets_taken}W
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
                            className="inline-flex items-center gap-1 rounded-md border border-[#EF4444]/45 bg-[#EF4444]/10 px-2.5 py-1 text-[11px] font-bold text-red-200 transition hover:bg-[#EF4444]/25 disabled:opacity-50"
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
                              className="rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-500/25"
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
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2937] pb-4">
              <div>
                <h2 className="font-display text-base font-bold uppercase tracking-wider text-white">
                  Tournament Desk Messages ({(data.contactMessages || []).length})
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  All inquiries submitted via the /contact form appear here in real time.
                </p>
              </div>
            </div>

            {(!data.contactMessages || data.contactMessages.length === 0) ? (
              <div className="rounded-xl border border-dashed border-[#1F2937] bg-[#090D16] p-8 text-center text-xs text-slate-400">
                No messages received yet. Submissions from{" "}
                <code className="font-mono text-[#2563EB]">/contact</code> will appear here automatically.
              </div>
            ) : (
              <div className="space-y-4">
                {data.contactMessages.map((msg) => {
                  const currentStatus = msgStatuses[msg.id] ?? msg.status ?? "OPEN";
                  const currentReply = msgReplies[msg.id] ?? msg.admin_reply ?? "";
                  const savedStatus = msg.status ?? "OPEN";
                  const statusStyle =
                    savedStatus === "RESOLVED"
                      ? "border-[#10B981]/50 bg-[#10B981]/15 text-[#10B981]"
                      : savedStatus === "IN_PROGRESS"
                        ? "border-[#2563EB]/60 bg-[#2563EB]/20 text-blue-300"
                        : "border-[#F97316]/60 bg-[#F97316]/15 text-[#F97316]";

                  return (
                    <article
                      key={msg.id}
                      className="broadcast-panel space-y-3.5 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-[#2563EB]/20 border border-[#2563EB]/50 px-2 py-0.5 font-mono text-[10px] font-bold text-blue-300">
                              {msg.ticket_code}
                            </span>
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${statusStyle}`}
                            >
                              {savedStatus.replace("_", " ")}
                            </span>
                            <span className="rounded border border-[#1F2937] bg-[#090D16] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                              {msg.category.replace(/_/g, " ")}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {new Date(msg.created_at).toLocaleString()}
                            </span>
                          </div>
                          <h3 className="font-display text-base font-bold text-white">
                            {msg.subject}
                          </h3>
                          <p className="text-xs text-slate-400">
                            From:{" "}
                            <strong className="text-slate-200">{msg.name}</strong>{" "}
                            (
                            <a
                              href={`mailto:${msg.email}`}
                              className="font-mono text-[#2563EB] hover:underline"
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

                      <p className="whitespace-pre-wrap rounded-lg border border-[#1F2937] bg-[#090D16] p-3 text-xs leading-relaxed text-slate-200">
                        {msg.message}
                      </p>

                      {/* Inline Ticket Status & Official Response Editor */}
                      <div className="space-y-2.5 border-t border-[#1F2937] pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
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
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div>
                    <h2 className="text-sm font-black uppercase tracking-wider text-white">
                      WhatsApp Community Alerts
                    </h2>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Auto-queues ready-to-share alerts for Next Match, Toss Result, Winner, and Man of the Match.
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-slate-200">
                    <input
                      type="checkbox"
                      checked={waEnabled}
                      onChange={(e) => setWaEnabled(e.target.checked)}
                      className="h-4 w-4 accent-[#10B981]"
                    />
                    <span>{waEnabled ? "Active" : "Paused"}</span>
                  </label>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
                    Community Name
                  </label>
                  <input
                    value={waCommunityName}
                    onChange={(e) => setWaCommunityName(e.target.value)}
                    placeholder="BCA Premier League Community"
                    className="broadcast-input text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-400">
                    Public Live Scoreboard Link (Optional)
                  </label>
                  <input
                    type="url"
                    value={waPublicUrl}
                    onChange={(e) => setWaPublicUrl(e.target.value)}
                    placeholder="https://your-domain.com/dashboard"
                    className="broadcast-input font-mono text-xs"
                  />
                </div>

                <div className="space-y-2 rounded-xl border border-[#1F2937] bg-[#090D16] p-3.5 text-xs text-slate-200">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Auto-Queue Triggers
                  </p>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={waNotifyNext}
                      onChange={(e) => setWaNotifyNext(e.target.checked)}
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    <span>Next Match Scheduled (Team names, venue &amp; time)</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={waNotifyToss}
                      onChange={(e) => setWaNotifyToss(e.target.checked)}
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    <span>Toss Result (Winner &amp; BAT/BOWL decision)</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={waNotifyComplete}
                      onChange={(e) => setWaNotifyComplete(e.target.checked)}
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    <span>Match Completed (Winner, scores &amp; Man of the Match)</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={waIncludeUpNext}
                      onChange={(e) => setWaIncludeUpNext(e.target.checked)}
                      className="h-4 w-4 accent-[#10B981]"
                    />
                    <span>Continue with Up Next match inside Result alert</span>
                  </label>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="broadcast-btn-primary flex-1"
                  >
                    <Save className="h-4 w-4" />
                    <span>Save Alert Settings</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleWhatsAppAction(
                        { action: "TEST" },
                        "Test WhatsApp alert added to the share queue."
                      )
                    }
                    className="broadcast-btn-secondary"
                  >
                    <Send className="h-4 w-4" />
                    <span>Test Alert</span>
                  </button>
                </div>
              </form>

              {/* On-Demand Match Alert Generator */}
              <div className="broadcast-card space-y-3 p-5">
                <h3 className="border-b border-slate-800 pb-2.5 text-xs font-black uppercase tracking-wider text-white">
                  Generate Match Alert On Demand
                </h3>
                {data.matches.length === 0 ? (
                  <p className="text-xs text-slate-400">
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
                              ? "border-[#2563EB] bg-[#2563EB]/20 text-white"
                              : "border-[#1F2937] bg-[#090D16] text-slate-400 hover:text-white"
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
                      className="broadcast-btn-primary w-full bg-[#10B981] text-slate-950 hover:bg-emerald-400"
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
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h2 className="text-sm font-black uppercase tracking-wider text-white">
                    WhatsApp Share Queue
                  </h2>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Every scheduled match, toss, and final result appears here ready for one-click WhatsApp sharing.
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
                <div className="rounded-xl border border-dashed border-slate-800 bg-[#090D16] p-8 text-center text-xs text-slate-400">
                  No queued alerts yet. Click <strong>Test Alert</strong> or schedule a match, record a toss, or complete a match to generate ready-to-share WhatsApp Community messages here.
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
                          <span className="rounded bg-[#2563EB]/20 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-blue-300">
                            {log.event_type.replace("_", " ")}
                          </span>
                          <span className="rounded bg-[#10B981]/20 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#10B981]">
                            READY TO SHARE
                          </span>
                          <span className="text-xs font-bold text-white">
                            {log.headline}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-400">
                          {new Date(log.created_at).toLocaleString("en-IN", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>

                      <pre className="whitespace-pre-wrap rounded-lg border border-[#1F2937] bg-[#090D16] p-3 font-sans text-xs leading-relaxed text-slate-200">
                        {log.message_text}
                      </pre>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleCopyAlertText(log.id, log.message_text)}
                          className="broadcast-btn-secondary px-2.5 py-1.5 text-xs"
                        >
                          {copiedAlertId === log.id ? (
                            <Check className="h-3.5 w-3.5 text-[#10B981]" />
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
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#10B981]/50 bg-[#10B981]/15 px-3 py-1.5 text-xs font-bold text-[#10B981] transition hover:bg-[#10B981] hover:text-slate-950"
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
              <h2 className="border-b border-slate-800 pb-3 text-sm font-black uppercase tracking-wider text-white">
                Global Tournament Configuration
              </h2>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-400">
                    Tournament Title
                  </label>
                  <input
                    value={cfgName}
                    onChange={(e) => setCfgName(e.target.value)}
                    className="broadcast-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-400">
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
                  <label className="mb-1 block text-xs font-semibold text-slate-400">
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
                  <label className="mb-1 block text-xs font-semibold text-slate-400">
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
                  <label className="mb-1 block text-xs font-semibold text-slate-400">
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
                <label className="mb-1 block text-xs font-semibold text-slate-400">
                  Official Tournament Rules
                </label>
                <textarea
                  rows={5}
                  value={cfgRules}
                  onChange={(e) => setCfgRules(e.target.value)}
                  className="broadcast-input"
                />
              </div>

              <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-200">
                <input
                  type="checkbox"
                  checked={cfgAuctionLive}
                  onChange={(e) => setCfgAuctionLive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-sky-500"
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
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <h2 className="flex items-center gap-2 text-sm font-black uppercase tracking-wider text-white">
                    <Lock className="h-4 w-4 text-[#2563EB]" />
                    <span>Change Admin Password</span>
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowAdminPw((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md border border-[#1F2937] bg-[#090D16] px-2 py-1 text-[11px] font-semibold text-slate-300 transition hover:text-white"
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

                <p className="text-xs text-slate-400">
                  Signed in as{" "}
                  <strong className="font-mono text-slate-200">
                    {session.username}
                  </strong>
                  . Password must be at least 8 characters with uppercase,
                  lowercase, and a number.
                </p>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-400">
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
                  <label className="mb-1 block text-xs font-semibold text-slate-400">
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
                  <label className="mb-1 block text-xs font-semibold text-slate-400">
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

                <button
                  type="submit"
                  disabled={pwSaving}
                  className="broadcast-btn-primary w-full"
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
                <h2 className="border-b border-slate-800 pb-3 text-sm font-black uppercase tracking-wider text-amber-300">
                  Admin TOTP 2FA Security Vault
                </h2>
                <p className="text-xs leading-relaxed text-slate-300">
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
                  <div className="rounded-xl border border-slate-800 bg-[#080D18] p-4 text-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrInfo.qrDataUrl}
                      alt="Admin TOTP QR"
                      className="mx-auto h-44 w-44 rounded-lg bg-white p-2"
                    />
                    <p className="mt-2 font-mono text-xs text-amber-300">
                      {qrInfo.secret}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Scan with Google Authenticator, Authy, or 1Password
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

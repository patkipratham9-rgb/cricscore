"use client";

import { useCallback, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Crown,
  Download,
  Edit3,
  FileText,
  Gavel,
  Hash,
  Lock,
  Mail,
  Phone,
  Plus,
  Radio,
  Save,
  Shield,
  Trash2,
  UserCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Footer } from "@/components/Footer";
import { LiveMatchCard } from "@/components/LiveMatchCard";
import { Navbar } from "@/components/Navbar";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamLogo } from "@/components/TeamLogo";
import {
  PlayerMiniSparkline,
  PlayerPerformanceGraphCard,
} from "@/components/PlayerPerformanceGraph";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import {
  apiFetch,
  OP_TEAM_EXPORT,
  OP_TEAM_JERSEY,
  OP_TEAM_PORTAL,
  OP_TEAM_ROSTER,
} from "@/lib/client-api";
import { formatDateTimeIST } from "@/lib/date-ist";
import {
  canManageTeamJerseys,
  detectDuplicateJerseys,
  normalizeJerseyNumber,
  suggestAvailableJerseyNumbers,
} from "@/lib/jersey";
import { formatCurrencyINR } from "@/lib/scoring";
import type {
  BallEventRecord,
  CoachingStaffMember,
  MatchRecord,
  PlayerRecord,
  SessionPayload,
  TeamRecord,
} from "@/types";

export interface TeamPortalPayload {
  team: TeamRecord;
  squad: PlayerRecord[];
  teamMatches: MatchRecord[];
  activeMatch: MatchRecord | null;
  activeMatchBalls: BallEventRecord[];
  opponentTeam: TeamRecord | null;
  opponentSquad: PlayerRecord[];
  allTeams: TeamRecord[];
  auctionTicker?: {
    auctionLive: boolean;
    auctionCompleted: boolean;
    remainingPoolCount: number;
    soldCount: number;
    unsoldCount: number;
    totalApprovedCount: number;
    activePlayer: PlayerRecord | null;
    highestBidAmount: number | null;
    leadingTeamName: string | null;
    leadingTeamCode: string | null;
  };
}

interface TeamPortalClientProps {
  session: SessionPayload;
  initialData: TeamPortalPayload;
  tournamentName: string;
}

export function TeamPortalClient({
  session,
  initialData,
  tournamentName,
}: TeamPortalClientProps) {
  const [data, setData] = useState<TeamPortalPayload>(initialData);
  const [selectedTeamId, setSelectedTeamId] = useState(initialData.team.id);
  const [focusedPlayerId, setFocusedPlayerId] = useState<string | null>(null);

  // Team Profile & Principal state
  const [principalName, setPrincipalName] = useState(
    initialData.team.principal_name
  );
  const [principalEmail, setPrincipalEmail] = useState(
    initialData.team.principal_email
  );
  const [principalPhone, setPrincipalPhone] = useState(
    initialData.team.principal_phone
  );
  const [motto, setMotto] = useState(initialData.team.motto);
  const [staff, setStaff] = useState<CoachingStaffMember[]>(
    initialData.team.coaching_staff || []
  );

  // New Coach inputs
  const [coachName, setCoachName] = useState("");
  const [coachRole, setCoachRole] = useState("");
  const [coachExp, setCoachExp] = useState("");

  const [saving, setSaving] = useState(false);
  const [downloadingCsv, setDownloadingCsv] = useState(false);
  const [toast, setToast] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Duplicate Jersey Resolution Modal state
  const [jerseyModalPlayer, setJerseyModalPlayer] = useState<PlayerRecord | null>(
    null
  );
  const [jerseyNewValue, setJerseyNewValue] = useState("");
  const [jerseyReason, setJerseyReason] = useState("");
  const [jerseyBusy, setJerseyBusy] = useState(false);
  const [jerseyError, setJerseyError] = useState<string | null>(null);

  const jerseyReport = detectDuplicateJerseys(data.squad, data.team.id);
  const canEditDuplicateJerseys = canManageTeamJerseys(session, data.team.id);
  const availableJerseySuggestions = suggestAvailableJerseyNumbers(
    data.squad,
    data.team.id,
    6
  );

  function openResolveJerseyModal(player: PlayerRecord) {
    setJerseyModalPlayer(player);
    setJerseyNewValue(
      availableJerseySuggestions[0] !== undefined
        ? String(availableJerseySuggestions[0])
        : ""
    );
    setJerseyReason(
      `Resolved duplicate jersey #${player.jersey_number ?? "--"} collision`
    );
    setJerseyError(null);
  }

  async function handleResolveJerseySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!jerseyModalPlayer) return;
    setJerseyError(null);

    const parsedNum = normalizeJerseyNumber(jerseyNewValue);
    if (parsedNum === null) {
      setJerseyError("Enter a valid jersey number between 0 and 999.");
      return;
    }
    const existingOwner = data.squad.find(
      (p) =>
        p.id !== jerseyModalPlayer.id &&
        normalizeJerseyNumber(p.jersey_number) === parsedNum
    );
    if (existingOwner) {
      setJerseyError(
        `Jersey #${parsedNum} is already assigned to ${existingOwner.name}. Choose a unique number.`
      );
      return;
    }

    setJerseyBusy(true);
    try {
      const res = await apiFetch(OP_TEAM_JERSEY, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId: jerseyModalPlayer.id,
          newNumber: parsedNum,
          reason: jerseyReason.trim(),
        }),
      });
      const out = await res.json();
      if (!res.ok) {
        setJerseyError(out.error || "Could not reassign jersey number.");
        return;
      }
      showToast(
        "ok",
        `Jersey number for ${jerseyModalPlayer.name} updated to #${parsedNum} and logged.`
      );
      setJerseyModalPlayer(null);
      await syncPortal();
    } catch {
      setJerseyError("Network error while updating jersey number.");
    } finally {
      setJerseyBusy(false);
    }
  }

  const syncPortal = useCallback(
    async (teamIdOverride?: string) => {
      const targetId = teamIdOverride || selectedTeamId;
      try {
        const res = await apiFetch(OP_TEAM_PORTAL, {
          query: { teamId: targetId },
          cache: "no-store",
        });
        if (res.ok) {
          const next = (await res.json()) as TeamPortalPayload;
          setData(next);
          if (teamIdOverride) {
            setPrincipalName(next.team.principal_name);
            setPrincipalEmail(next.team.principal_email);
            setPrincipalPhone(next.team.principal_phone);
            setMotto(next.team.motto);
            setStaff(next.team.coaching_staff || []);
          }
        }
      } catch {
        // ignore
      }
    },
    [selectedTeamId]
  );

  const realtimeStatus = useRealtimeSync(() => {
    void syncPortal();
  });

  function showToast(type: "ok" | "err", text: string) {
    setToast({ type, text });
    setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 4500);
  }

  function jumpToPlayerGraph(playerId: string) {
    setFocusedPlayerId(playerId);
    const el = document.getElementById(`player-graph-${playerId}`);
    if (el) {
      el.scrollIntoView({ block: "center" });
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiFetch(OP_TEAM_PORTAL, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teamId: data.team.id,
          principal_name: principalName,
          principal_email: principalEmail,
          principal_phone: principalPhone,
          motto,
          coaching_staff: staff,
        }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || "Failed to save team profile.");
      showToast("ok", "Team Principal & support staff updated.");
      await syncPortal();
    } catch (err) {
      showToast(
        "err",
        err instanceof Error ? err.message : "Failed to update team profile."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!coachName.trim() || !coachRole.trim()) return;
    const nextStaff = [
      ...staff,
      {
        name: coachName.trim(),
        role: coachRole.trim(),
        experience: coachExp.trim() || "5 yrs",
      },
    ];
    try {
      const res = await apiFetch(OP_TEAM_PORTAL, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teamId: data.team.id,
          coaching_staff: nextStaff,
        }),
      });
      if (!res.ok) throw new Error("Failed to add support staff.");
      setStaff(nextStaff);
      setCoachName("");
      setCoachRole("");
      setCoachExp("");
      showToast("ok", "Support staff member added.");
      await syncPortal();
    } catch (err) {
      showToast(
        "err",
        err instanceof Error ? err.message : "Could not add support staff."
      );
    }
  }

  async function handleRemoveStaff(idx: number) {
    const nextStaff = staff.filter((_, i) => i !== idx);
    try {
      const res = await apiFetch(OP_TEAM_PORTAL, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teamId: data.team.id,
          coaching_staff: nextStaff,
        }),
      });
      if (!res.ok) throw new Error("Failed to remove staff member.");
      setStaff(nextStaff);
      showToast("ok", "Staff member removed.");
      await syncPortal();
    } catch (err) {
      showToast(
        "err",
        err instanceof Error ? err.message : "Could not remove staff member."
      );
    }
  }

  async function togglePlayerFlag(
    player: PlayerRecord,
    field: "is_playing_xi" | "is_captain"
  ) {
    try {
      const res = await apiFetch(OP_TEAM_ROSTER, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playerId: player.id,
          [field]: !player[field],
        }),
      });
      if (!res.ok) throw new Error("Roster update failed.");
      showToast(
        "ok",
        `Updated ${player.name} (${field === "is_captain" ? "Captaincy" : "Playing XI"}).`
      );
      await syncPortal();
    } catch (err) {
      showToast(
        "err",
        err instanceof Error ? err.message : "Could not update player status."
      );
    }
  }

  const purseSpent = Math.max(
    0,
    data.team.purse_limit - data.team.purse_remaining
  );
  const auctionCompleted = Boolean(data.auctionTicker?.auctionCompleted);
  const canDownloadSquad = auctionCompleted && data.squad.length > 0;

  async function handleDownloadCsv() {
    if (!auctionCompleted) {
      showToast("err", "Player list download unlocks once the auction is over.");
      return;
    }
    if (data.squad.length === 0) {
      showToast("err", "No players acquired to download.");
      return;
    }
    setDownloadingCsv(true);
    try {
      const res = await apiFetch(OP_TEAM_EXPORT, {
        query: { teamId: data.team.id },
        cache: "no-store",
      });
      if (!res.ok) {
        let msg = "Failed to export player list.";
        try {
          const out = await res.json();
          if (out?.error) msg = out.error;
        } catch {
          // ignore non-json error body
        }
        throw new Error(msg);
      }

      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/i);
      const slug =
        (data.team.short_code || data.team.name)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "team";
      const filename = match?.[1] || `${slug}-auction-players.csv`;

      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
      showToast("ok", `Downloaded ${filename} (${data.squad.length} players).`);
    } catch (err) {
      showToast(
        "err",
        err instanceof Error ? err.message : "Could not download player list."
      );
    } finally {
      setDownloadingCsv(false);
    }
  }

  function handlePrintSquadPdf() {
    if (!auctionCompleted) {
      showToast("err", "Player list download unlocks once the auction is over.");
      return;
    }
    if (data.squad.length === 0) {
      showToast("err", "No players acquired to print.");
      return;
    }

    const esc = (v: string | number | null | undefined) =>
      String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    const roleLabel = (role: string) =>
      role === "BATTER"
        ? "Batsman"
        : role === "BOWLER"
          ? "Bowler"
          : role === "ALL_ROUNDER"
            ? "All-Rounder"
            : role === "WICKET_KEEPER"
              ? "Wicket-Keeper"
              : role;

    const sortedSquad = [...data.squad].sort((a, b) => {
      const diff =
        (b.sold_price || b.auction_price || 0) -
        (a.sold_price || a.auction_price || 0);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });

    const totalSold = sortedSquad.reduce(
      (sum, p) => sum + Math.max(0, p.sold_price || p.auction_price || 0),
      0
    );

    const rowsHtml = sortedSquad
      .map((p, idx) => {
        const sold = Math.max(0, p.sold_price || p.auction_price || 0);
        const badges = [
          p.is_captain ? "CAPTAIN" : "",
          p.is_playing_xi ? "XI" : "BENCH",
        ]
          .filter(Boolean)
          .join(" · ");
        return `
          <tr>
            <td class="mono center">${idx + 1}</td>
            <td class="mono center">${p.jersey_number !== null ? `#${esc(p.jersey_number)}` : "--"}</td>
            <td>
              <div class="pname">${esc(p.name)}</div>
              <div class="psub">${esc(p.nationality || "")}${p.age ? ` · Age ${esc(p.age)}` : ""}</div>
            </td>
            <td>${esc(roleLabel(p.role))}</td>
            <td>${esc(p.batting_style)} / ${esc(p.bowling_style)}</td>
            <td class="mono right">${esc(formatCurrencyINR(p.base_price || 0))}</td>
            <td class="mono right bold">${sold > 0 ? esc(formatCurrencyINR(sold)) : "Direct"}</td>
            <td class="center"><span class="tag">${esc(badges)}</span></td>
          </tr>`;
      })
      .join("");

    const printedAt = formatDateTimeIST(new Date());

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(data.team.name)} - Official Auction Player List</title>
  <style>
    @page { size: A4 landscape; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 0; font-size: 12px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #1e3a8a; padding-bottom: 12px; margin-bottom: 16px; }
    .eyebrow { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.14em; color: #2563eb; margin: 0 0 4px; }
    h1 { font-size: 22px; margin: 0 0 4px; color: #090d16; }
    .meta { font-size: 11px; color: #475569; margin: 0; }
    .summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
    .stat { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
    .stat-label { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; }
    .stat-val { font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 2px; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th { background: #0f172a; color: #ffffff; text-align: left; padding: 7px 8px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; }
    td { padding: 7px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: middle; }
    tr:nth-child(even) td { background: #f8fafc; }
    .pname { font-weight: 700; color: #0f172a; }
    .psub { font-size: 10px; color: #64748b; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
    .right { text-align: right; }
    .center { text-align: center; }
    .bold { font-weight: 700; color: #047857; }
    .tag { display: inline-block; border: 1px solid #cbd5e1; border-radius: 4px; padding: 2px 6px; font-size: 9px; font-weight: 700; color: #334155; }
    tfoot td { background: #eef2ff !important; font-weight: 800; border-top: 2px solid #1e3a8a; }
    .footer { margin-top: 18px; display: flex; justify-content: space-between; font-size: 10px; color: #64748b; border-top: 1px solid #cbd5e1; padding-top: 8px; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <p class="eyebrow">${esc(tournamentName)} · Official Post-Auction Squad Sheet</p>
      <h1>${esc(data.team.name)} (${esc(data.team.short_code)})</h1>
      <p class="meta">Team Principal: ${esc(data.team.principal_name)}${data.team.principal_email ? ` · ${esc(data.team.principal_email)}` : ""}</p>
    </div>
    <div style="text-align:right">
      <p class="meta"><strong>Generated:</strong> ${esc(printedAt)}</p>
      <p class="meta"><strong>Status:</strong> Auction Completed</p>
    </div>
  </div>

  <div class="summary">
    <div class="stat">
      <div class="stat-label">Acquired Players</div>
      <div class="stat-val">${sortedSquad.length} / ${data.team.max_squad_size || 15}</div>
    </div>
    <div class="stat">
      <div class="stat-label">Purse Limit</div>
      <div class="stat-val">${esc(formatCurrencyINR(data.team.purse_limit))}</div>
    </div>
    <div class="stat">
      <div class="stat-label">Total Spent</div>
      <div class="stat-val">${esc(formatCurrencyINR(purseSpent))}</div>
    </div>
    <div class="stat">
      <div class="stat-label">Purse Remaining</div>
      <div class="stat-val">${esc(formatCurrencyINR(data.team.purse_remaining))}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="center">#</th>
        <th class="center">Jersey</th>
        <th>Player Name</th>
        <th>Role</th>
        <th>Batting / Bowling Style</th>
        <th class="right">Base Price</th>
        <th class="right">Sold Price</th>
        <th class="center">Status</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="6" class="right">TOTAL AUCTION SPEND (${sortedSquad.length} PLAYERS)</td>
        <td class="mono right">${esc(formatCurrencyINR(totalSold))}</td>
        <td></td>
      </tr>
    </tfoot>
  </table>

  <div class="footer">
    <span>CricScore Official Tournament Records</span>
    <span>Team Principal Signature: ____________________________</span>
  </div>
</body>
</html>`;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      showToast("err", "Unable to open print preview in this browser.");
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    const triggerPrint = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => iframe.remove(), 1500);
      }
    };
    setTimeout(triggerPrint, 200);
  }

  const liveMatchTeams = data.opponentTeam
    ? [data.team, data.opponentTeam]
    : [data.team];
  const liveMatchPlayers = [...data.squad, ...data.opponentSquad];

  return (
    <div className="min-h-screen pb-16">
      <Navbar
        session={session}
        realtimeStatus={realtimeStatus}
        tournamentName={tournamentName}
      />

      <main className="mx-auto max-w-7xl space-y-6 px-4 pt-6 sm:px-6">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Team Portal" },
            { label: data.team.name },
          ]}
        />

        {/* Franchise Banner (Soft Daylight Stadium tint using team's custom primary_color) */}
        <section
          className="broadcast-card relative overflow-hidden p-5 sm:p-6"
          style={{
            borderColor: `${data.team.primary_color}45`,
            backgroundImage: `linear-gradient(135deg, ${data.team.primary_color}1A 0%, ${data.team.primary_color}0A 45%, #FFFFFF 100%)`,
          }}
        >
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-1.5"
            style={{
              background: `linear-gradient(90deg, ${data.team.primary_color} 0%, ${data.team.primary_color}99 55%, transparent 100%)`,
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <TeamLogo
                name={data.team.name}
                shortCode={data.team.short_code}
                logoUrl={data.team.logo_url}
                primaryColor={data.team.primary_color}
                size="xl"
                className="h-16 w-16 border-2 text-xl shadow-lg"
              />
              <div>
                <p
                  className="text-[11px] font-bold uppercase tracking-[0.2em]"
                  style={{ color: data.team.primary_color }}
                >
                  Franchise Operations Portal
                </p>
                <h1 className="font-display text-2xl font-bold text-[#0F172A] sm:text-3xl">
                  {data.team.name}
                </h1>
                <p className="text-xs italic text-[#64748B]">
                  “{data.team.motto || "Compete with Honor"}”
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[#334155]">
                  {data.team.principal_email && (
                    <a
                      href={`mailto:${data.team.principal_email}`}
                      className="inline-flex items-center gap-1 transition hover:text-[#1D4ED8]"
                    >
                      <Mail className="h-3 w-3 text-[#1D4ED8]" />
                      <span>{data.team.principal_email}</span>
                    </a>
                  )}
                  {data.team.principal_phone && (
                    <a
                      href={`tel:${data.team.principal_phone.replace(/\s+/g, "")}`}
                      className="inline-flex items-center gap-1 transition hover:text-[#059669]"
                    >
                      <Phone className="h-3 w-3 text-[#059669]" />
                      <span>{data.team.principal_phone}</span>
                    </a>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {session.role === "ADMIN" && data.allTeams.length > 1 && (
                <select
                  value={selectedTeamId}
                  onChange={(e) => {
                    setSelectedTeamId(e.target.value);
                    void syncPortal(e.target.value);
                  }}
                  className="broadcast-input w-auto text-xs"
                >
                  {data.allTeams.map((t) => (
                    <option key={t.id} value={t.id}>
                      Switch Team: {t.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="rounded-xl border border-[#059669]/45 bg-[#EEF2F7] px-4 py-2.5 text-right">
                <p className="flex items-center justify-end gap-1 text-[10px] font-bold uppercase text-[#64748B]">
                  <Wallet className="h-3 w-3 text-[#059669]" />
                  Remaining Purse
                </p>
                <p className="font-mono text-lg font-extrabold text-[#059669] tabular-nums">
                  {formatCurrencyINR(data.team.purse_remaining)}
                </p>
                <p className="text-[10px] text-[#64748B]">
                  Spent {formatCurrencyINR(purseSpent)} of{" "}
                  {formatCurrencyINR(data.team.purse_limit)}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* LIVE AUCTION SPOTLIGHT & POST-AUCTION SQUAD DOWNLOAD */}
        {data.auctionTicker && (
          <section
            className={`broadcast-card space-y-4 px-5 py-4 ${
              auctionCompleted
                ? "border-[#059669]/50"
                : data.auctionTicker.activePlayer
                  ? "border-[#EA580C]/40"
                  : ""
            }`}
          >
            {/* Top Status & Team Purse Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-black uppercase tracking-wider ${
                    data.auctionTicker.activePlayer
                      ? "border-[#EA580C]/70 bg-[#EA580C]/15 text-[#EA580C]"
                      : auctionCompleted
                        ? "border-[#059669]/70 bg-[#059669]/15 text-[#059669]"
                        : "border-[#E2E8F0] bg-[#EEF2F7] text-[#64748B]"
                  }`}
                >
                  {auctionCompleted ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <Gavel className="h-3.5 w-3.5" />
                  )}
                  {data.auctionTicker.activePlayer
                    ? "AUCTION LIVE"
                    : auctionCompleted
                      ? "AUCTION COMPLETED"
                      : "AUCTION IN PROGRESS"}
                </span>

                {data.auctionTicker.activePlayer ? (
                  <span className="text-xs font-semibold text-[#64748B]">
                    Player currently on the live auction block
                  </span>
                ) : auctionCompleted ? (
                  <p className="text-xs text-[#059669]">
                    Auction has concluded. Your official acquired player list ({data.squad.length}{" "}
                    {data.squad.length === 1 ? "player" : "players"}) is ready to download.
                  </p>
                ) : (
                  <p className="text-xs text-[#64748B]">
                    {data.auctionTicker.remainingPoolCount > 0
                      ? `${data.auctionTicker.remainingPoolCount} approved ${
                          data.auctionTicker.remainingPoolCount === 1 ? "player" : "players"
                        } remaining in the auction pool. Player list download unlocks once the auction ends.`
                      : "Auction is currently open. Player list download unlocks once the auction is concluded."}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] px-3 py-1.5">
                  Purse Left:{" "}
                  <strong className="font-mono text-[#059669] tabular-nums">
                    {formatCurrencyINR(data.team.purse_remaining)}
                  </strong>
                </span>
                <span className="rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] px-3 py-1.5">
                  Squad:{" "}
                  <strong className="font-mono text-[#0F172A] tabular-nums">
                    {data.squad.length}/{data.team.max_squad_size || 15}
                  </strong>
                </span>

                {auctionCompleted ? (
                  <>
                    <button
                      type="button"
                      disabled={!canDownloadSquad || downloadingCsv}
                      onClick={() => void handleDownloadCsv()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#059669]/60 bg-[#059669] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#047857] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{downloadingCsv ? "Exporting..." : "Download CSV"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canDownloadSquad}
                      onClick={handlePrintSquadPdf}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#1D4ED8]/60 bg-[#1D4ED8]/15 px-3 py-1.5 text-xs font-bold text-[#1D4ED8] transition hover:bg-[#1D4ED8]/25 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>Print / Save PDF</span>
                    </button>
                  </>
                ) : (
                  <span
                    title="Player list downloads unlock automatically after the auction concludes"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] px-3 py-1.5 text-[11px] font-semibold text-[#64748B]"
                  >
                    <Lock className="h-3 w-3 text-[#64748B]" />
                    <span>Export Unlocks After Auction</span>
                  </span>
                )}
              </div>
            </div>

            {/* Active Player Full Details Panel */}
            {data.auctionTicker.activePlayer && (() => {
              const ap = data.auctionTicker.activePlayer;
              return (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#EEF2F7] p-4">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start min-w-0 flex-1">
                      <PlayerAvatar
                        name={ap.name}
                        photoUrl={ap.photo_url}
                        size="lg"
                        accentColor="#EA580C"
                      />
                      <div className="min-w-0 flex-1 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-display text-lg font-extrabold text-[#0F172A] sm:text-xl">
                            {ap.name}
                          </h2>
                          <span className="rounded-md border border-[#1D4ED8]/30 bg-[#1D4ED8]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#1D4ED8]">
                            {ap.role.replace("_", " ")}
                          </span>
                          {ap.jersey_number !== null && (
                            <span className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2 py-0.5 font-mono text-[10px] font-bold text-[#334155]">
                              #{ap.jersey_number}
                            </span>
                          )}
                          {ap.age !== null && (
                            <span className="text-xs font-medium text-[#64748B]">
                              Age {ap.age}
                            </span>
                          )}
                          {ap.nationality && (
                            <span className="text-xs font-medium text-[#64748B]">
                              · {ap.nationality}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                              Batting Style
                            </p>
                            <p className="mt-0.5 text-xs font-semibold text-[#0F172A]">
                              {ap.batting_style || "Not specified"}
                            </p>
                          </div>
                          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                              Bowling Style
                            </p>
                            <p className="mt-0.5 text-xs font-semibold text-[#0F172A]">
                              {ap.bowling_style || "None"}
                            </p>
                          </div>
                          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                              Base Price
                            </p>
                            <p className="mt-0.5 font-mono text-xs font-bold text-[#0F172A] tabular-nums">
                              {formatCurrencyINR(ap.base_price)}
                            </p>
                          </div>
                          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                              Career Record
                            </p>
                            <p className="mt-0.5 font-mono text-xs font-bold text-[#0F172A] tabular-nums">
                              {ap.runs_scored}R · {ap.wickets_taken}W
                              {ap.highest_score > 0 ? ` · HS ${ap.highest_score}` : ""}
                            </p>
                          </div>
                        </div>

                        {ap.stats_summary && (
                          <p className="text-xs leading-relaxed text-[#334155]">
                            {ap.stats_summary}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Live Current Bid Summary Box */}
                    <div className="shrink-0 rounded-xl border border-[#EA580C]/45 bg-[#FFFFFF] px-5 py-3.5 text-left lg:min-w-[220px] lg:text-right">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-[#EA580C]">
                        {data.auctionTicker.highestBidAmount
                          ? "Current Highest Bid"
                          : "Opening Base Price"}
                      </p>
                      <p className="mt-1 whitespace-nowrap font-mono text-2xl font-extrabold text-[#0F172A] tabular-nums sm:text-3xl">
                        {formatCurrencyINR(
                          data.auctionTicker.highestBidAmount ?? ap.base_price
                        )}
                      </p>
                      <p className="mt-1 text-xs font-bold text-[#334155]">
                        {data.auctionTicker.leadingTeamName ? (
                          <>
                            Leading:{" "}
                            <span className="text-[#EA580C]">
                              {data.auctionTicker.leadingTeamName} (
                              {data.auctionTicker.leadingTeamCode})
                            </span>
                          </>
                        ) : (
                          <span className="text-[#64748B]">Awaiting Opening Bid</span>
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}
          </section>
        )}

        {toast && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
              toast.type === "ok"
                ? "border-[#059669]/50 bg-[#059669]/15 text-[#059669]"
                : "border-[#DC2626]/50 bg-[#DC2626]/15 text-[#DC2626]"
            }`}
          >
            {toast.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 text-[#059669]" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-[#DC2626]" />
            )}
            <span>{toast.text}</span>
          </div>
        )}

        {/* CONDITIONAL LIVE MATCH SCOREBOARD & SQUAD LINEUP PANEL */}
        {data.activeMatch && (
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1 text-xs font-black uppercase tracking-wider text-[#0F172A]"
                style={{
                  borderColor: `${data.team.primary_color}85`,
                  backgroundColor: `${data.team.primary_color}26`,
                }}
              >
                <Radio
                  className="h-3.5 w-3.5 animate-pulse"
                  style={{ color: data.team.primary_color }}
                />
                Active Match: Live Team Feed
              </span>
            </div>

            <LiveMatchCard
              match={data.activeMatch}
              teams={liveMatchTeams}
              players={liveMatchPlayers}
              recentBalls={data.activeMatchBalls}
              highlightTeamId={data.team.id}
              teamAccentColor={data.team.primary_color}
            />

            {/* Matchday Squad Lineup Comparison */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="broadcast-card p-4">
                <h3 className="text-xs font-black uppercase tracking-wider text-[#1D4ED8]">
                  {data.team.name}: Active Playing XI Lineup
                </h3>
                <div className="mt-3 space-y-1.5">
                  {data.squad
                    .filter((p) => p.is_playing_xi)
                    .map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between rounded-lg border border-[#1D4ED8]/50 bg-[#EEF2F7] px-3 py-2 text-xs"
                      >
                        <span className="font-bold text-[#0F172A]">
                          #{p.jersey_number ?? "--"} {p.name}{" "}
                          {p.is_captain && (
                            <span className="ml-1 rounded bg-[#1D4ED8] px-1.5 py-0.5 text-[10px] font-black text-white">
                              C
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-[#1D4ED8]">
                          {p.role.replace("_", " ")}
                        </span>
                      </div>
                    ))}
                </div>
              </div>

              {data.opponentTeam && (
                <div className="broadcast-card p-4">
                  <h3 className="text-xs font-black uppercase tracking-wider text-[#0F172A]">
                    {data.opponentTeam.name}: Opponent Lineup
                  </h3>
                  <div className="mt-3 space-y-1.5">
                    {data.opponentSquad
                      .filter((p) => p.is_playing_xi)
                      .map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center justify-between rounded-lg border border-[#1D4ED8]/50 bg-[#EEF2F7] px-3 py-2 text-xs"
                        >
                          <span className="font-semibold text-[#1D4ED8]">
                            #{p.jersey_number ?? "--"} {p.name}
                            {p.is_captain && (
                              <span className="ml-1 rounded bg-[#1D4ED8]/25 px-1.5 py-0.5 text-[10px] text-[#1D4ED8]">
                                C
                              </span>
                            )}
                          </span>
                          <span className="text-[11px] text-[#1D4ED8]">
                            {p.role.replace("_", " ")}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* TEAM AUCTION & SQUAD CARDS (HIGH-RES PHOTOS & FULL DETAILS) */}
        <section className="broadcast-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
            <div className="flex items-center gap-2.5">
              <div
                className="flex h-9 w-9 items-center justify-center rounded-xl border"
                style={{
                  borderColor: `${data.team.primary_color}66`,
                  backgroundColor: `${data.team.primary_color}22`,
                  color: data.team.primary_color,
                }}
              >
                <Gavel className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold tracking-tight text-[#0F172A] sm:text-lg">
                  Team Auction Acquisitions &amp; Squad Profiles ({data.squad.length})
                </h2>
                <p className="text-xs text-[#64748B]">
                  High-resolution player portraits, playing styles, career summaries, base prices, and final sold prices
                </p>
              </div>
            </div>
          </div>

          {/* Duplicate Jersey Number Warning Banner */}
          {jerseyReport.hasDuplicates && (
            <div
              role="alert"
              className="mt-4 rounded-xl border-2 border-[#EA580C]/50 bg-[#EA580C]/10 p-4"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#EA580C]" />
                  <div>
                    <p className="text-xs font-black uppercase tracking-wider text-[#EA580C]">
                      Duplicate Jersey Number Conflict Detected ({jerseyReport.duplicateNumbers.length})
                    </p>
                    <p className="mt-1 text-xs text-[#0F172A]">
                      {jerseyReport.duplicateNumbers
                        .map((num) => {
                          const names = (jerseyReport.collisionsByNumber[num] || [])
                            .map((m) => m.name)
                            .join(", ");
                          return `#${num} (${names})`;
                        })
                        .join(" · ")}
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748B]">
                      {canEditDuplicateJerseys
                        ? "As the authorized Team Head, click Resolve Duplicate # on any highlighted player to assign a unique squad number."
                        : "Only the authenticated Team Head for this franchise (or an Admin) can resolve duplicate jersey numbers."}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {data.squad.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#E2E8F0] bg-[#EEF2F7] p-8 text-center text-xs text-[#64748B]">
              No players acquired yet. Players won in the official Live Auction will appear here with their photos and sold prices.
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {data.squad.map((p) => {
                const finalPrice = Math.max(0, p.sold_price || p.auction_price || 0);
                const hasJerseyConflict = jerseyReport.conflictingPlayerIds.has(p.id);
                return (
                  <div
                    key={p.id}
                    className={`broadcast-panel flex flex-col justify-between gap-3.5 p-4 ${
                      hasJerseyConflict
                        ? "border-2 border-[#EA580C]/65 ring-1 ring-[#EA580C]/25"
                        : ""
                    }`}
                  >
                    <div className="flex items-start gap-3.5">
                      <PlayerAvatar
                        name={p.name}
                        photoUrl={p.photo_url}
                        size="lg"
                        accentColor={data.team.primary_color}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-[#1D4ED8]/20 border border-[#1D4ED8]/40 px-2 py-0.5 text-[10px] font-bold uppercase text-[#1D4ED8]">
                            {p.role.replace("_", " ")}
                          </span>
                          {p.is_captain && (
                            <span className="rounded bg-[#EA580C]/20 border border-[#EA580C]/50 px-1.5 py-0.5 text-[10px] font-black uppercase text-[#EA580C]">
                              CAPTAIN
                            </span>
                          )}
                          {hasJerseyConflict && (
                            <span className="inline-flex items-center gap-1 rounded border border-[#DC2626]/50 bg-[#DC2626]/10 px-1.5 py-0.5 text-[10px] font-black uppercase text-[#DC2626]">
                              <AlertTriangle className="h-3 w-3" />
                              Duplicate #{p.jersey_number}
                            </span>
                          )}
                        </div>
                        <h3 className="truncate font-display text-base font-bold text-[#0F172A]">
                          {p.name}
                          {p.jersey_number !== null && (
                            <span className="ml-1.5 font-mono text-xs text-[#64748B]">
                              #{p.jersey_number}
                            </span>
                          )}
                        </h3>
                        {hasJerseyConflict && (
                          <button
                            type="button"
                            disabled={!canEditDuplicateJerseys}
                            onClick={() => openResolveJerseyModal(p)}
                            title={
                              canEditDuplicateJerseys
                                ? "Reassign this player to a unique jersey number"
                                : "Only the authenticated Team Head for this team can resolve duplicate jerseys"
                            }
                            className="mt-1 inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#EA580C]/60 bg-[#EA580C]/15 px-2.5 py-1 text-[11px] font-bold text-[#C2410C] transition hover:bg-[#EA580C] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <Edit3 className="h-3 w-3" />
                            <span>Resolve Duplicate Jersey #</span>
                          </button>
                        )}
                        <p className="text-[11px] text-[#64748B]">
                          {p.nationality}
                          {p.age ? ` · Age ${p.age}` : ""}
                        </p>
                        <p className="text-[11px] text-[#334155]">
                          {p.batting_style} · {p.bowling_style}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="rounded border border-[#EA580C]/40 bg-[#EA580C]/10 px-2 py-0.5 font-mono text-[11px] font-bold text-[#EA580C] tabular-nums">
                            {p.runs_scored} Runs
                          </span>
                          <span className="rounded border border-[#DC2626]/40 bg-[#DC2626]/10 px-2 py-0.5 font-mono text-[11px] font-bold text-[#DC2626] tabular-nums">
                            {p.wickets_taken} Wkts
                          </span>
                          <span className="rounded border border-[#E2E8F0] bg-[#EEF2F7] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#334155] tabular-nums">
                            {p.matches_played}M
                          </span>
                        </div>
                      </div>
                    </div>

                    {p.stats_summary && (
                      <p className="rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-2.5 text-xs leading-relaxed text-[#334155]">
                        {p.stats_summary}
                      </p>
                    )}

                    <div className="grid grid-cols-3 gap-2 border-t border-[#E2E8F0] pt-3 text-[11px]">
                      <div className="rounded-lg bg-[#EEF2F7] p-2">
                        <span className="block text-[9px] uppercase text-[#64748B]">
                          Base Price
                        </span>
                        <span className="font-mono font-bold text-[#0F172A] tabular-nums">
                          {formatCurrencyINR(p.base_price)}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#EEF2F7] p-2">
                        <span className="block text-[9px] uppercase text-[#64748B]">
                          Sold Price
                        </span>
                        <span className="font-mono font-bold text-[#059669] tabular-nums">
                          {finalPrice > 0 ? formatCurrencyINR(finalPrice) : "Direct"}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#EEF2F7] p-2">
                        <span className="block text-[9px] uppercase text-[#64748B]">
                          Tournament Best
                        </span>
                        <span className="font-mono font-bold text-[#0F172A] tabular-nums">
                          HS {p.highest_score} · {p.best_bowling || "0/0"}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* PER-PLAYER PERFORMANCE ANALYTICS GRAPHS */}
        <section className="broadcast-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D4ED8]/70 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1D4ED8] text-[#1D4ED8]">
                <BarChart3 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-black tracking-tight text-[#0F172A] sm:text-lg">
                  Player Performance Analytics ({data.squad.length} Players)
                </h2>
                <p className="text-xs text-[#1D4ED8]">
                  Interactive match-by-match runs, wickets, strike rate &amp; MVP progression for every squad member
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold text-[#1D4ED8]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#1D4ED8]" />
                Trend &amp; 6s
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#1D4ED8]" />
                Match Bars &amp; 4s
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-white" />
                Peak Markers
              </span>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            {data.squad.map((player) => (
              <PlayerPerformanceGraphCard
                key={player.id}
                player={player}
                highlighted={focusedPlayerId === player.id}
              />
            ))}
          </div>
        </section>

        {/* FULL PLAYER SQUAD ROSTER */}
        <section className="broadcast-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D4ED8]/70 pb-4">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-[#1D4ED8]" />
              <h2 className="text-base font-black text-[#0F172A]">
                Full Player Squad Roster ({data.squad.length})
              </h2>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-md border border-[#EA580C]/50 bg-[#EA580C]/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#EA580C]">
              <Gavel className="h-3.5 w-3.5" />
              Auction-Acquired Players Only
            </span>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1D4ED8]/70 text-[11px] uppercase tracking-wider text-[#1D4ED8]">
                  <th className="py-2.5 pr-3">Jersey</th>
                  <th className="py-2.5 pr-3">Player</th>
                  <th className="px-2 py-2.5">Role</th>
                  <th className="px-2 py-2.5">Form Graph</th>
                  <th className="px-2 py-2.5 text-right">Auction Price</th>
                  <th className="px-2 py-2.5 text-right">Season Stats</th>
                  <th className="px-2 py-2.5 text-center">Playing XI</th>
                  <th className="py-2.5 pl-2 text-center">Captain</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D4ED8]/40">
                {data.squad.map((p) => {
                  const hasConflict = jerseyReport.conflictingPlayerIds.has(p.id);
                  return (
                  <tr
                    key={p.id}
                    className={`transition hover:bg-[#1D4ED8]/10 ${
                      hasConflict ? "bg-[#EA580C]/5" : ""
                    }`}
                  >
                    <td className="py-3 pr-3 font-mono font-bold text-[#1D4ED8]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={hasConflict ? "text-[#DC2626]" : ""}>
                          #{p.jersey_number ?? "--"}
                        </span>
                        {hasConflict && (
                          <button
                            type="button"
                            disabled={!canEditDuplicateJerseys}
                            onClick={() => openResolveJerseyModal(p)}
                            title={
                              canEditDuplicateJerseys
                                ? "Resolve duplicate jersey number"
                                : "Team Head permission required"
                            }
                            className="inline-flex items-center gap-1 rounded border border-[#DC2626]/50 bg-[#DC2626]/10 px-1.5 py-0.5 text-[10px] font-black uppercase text-[#DC2626] transition hover:bg-[#DC2626] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <AlertTriangle className="h-2.5 w-2.5" />
                            Fix
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2.5">
                        <PlayerAvatar
                          name={p.name}
                          photoUrl={p.photo_url}
                          size="sm"
                          accentColor={data.team.primary_color}
                        />
                        <div>
                          <p className="font-bold text-[#0F172A]">{p.name}</p>
                          <p className="text-[10px] text-[#1D4ED8]">
                            {p.batting_style} · {p.bowling_style}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-3">
                      <span className="rounded bg-[#1D4ED8]/70 px-2 py-0.5 text-[10px] font-bold text-[#0F172A]">
                        {p.role.replace("_", " ")}
                      </span>
                    </td>
                    <td className="px-2 py-3">
                      <button
                        type="button"
                        onClick={() => jumpToPlayerGraph(p.id)}
                        title="Inspect full performance chart"
                        className="rounded-lg border border-[#1D4ED8]/60 bg-[#EEF2F7] px-2 py-1 transition hover:border-[#1D4ED8]"
                      >
                        <PlayerMiniSparkline player={p} />
                      </button>
                    </td>
                    <td className="px-2 py-3 text-right font-mono font-bold text-[#1D4ED8] tabular-nums">
                      {p.auction_price > 0
                        ? formatCurrencyINR(p.auction_price)
                        : "Retained"}
                    </td>
                    <td className="px-2 py-3 text-right font-mono text-[#0F172A] tabular-nums">
                      {p.runs_scored}R · {p.wickets_taken}W · {p.mvp_points} MVP
                    </td>
                    <td className="px-2 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => togglePlayerFlag(p, "is_playing_xi")}
                        className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition ${
                          p.is_playing_xi
                            ? "border border-[#1D4ED8]/70 bg-[#1D4ED8]/20 text-[#0F172A]"
                            : "border border-[#1D4ED8] bg-[#EEF2F7] text-[#1D4ED8]"
                        }`}
                      >
                        {p.is_playing_xi ? "IN XI" : "BENCH"}
                      </button>
                    </td>
                    <td className="py-3 pl-2 text-center">
                      <button
                        type="button"
                        onClick={() => togglePlayerFlag(p, "is_captain")}
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold ${
                          p.is_captain
                            ? "border border-[#1D4ED8] bg-[#1D4ED8] text-white"
                            : "text-[#1D4ED8] hover:text-[#0F172A]"
                        }`}
                      >
                        <Crown className="h-3 w-3" />
                        {p.is_captain ? "CAPT" : "Set"}
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* TEAM PRINCIPAL & COACHING STAFF */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Principal & Identity */}
          <form
            onSubmit={handleSaveProfile}
            className="broadcast-card space-y-3.5 p-5 lg:col-span-5"
          >
            <div className="flex items-center gap-2 border-b border-[#1D4ED8]/70 pb-3">
              <Shield className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="text-sm font-black uppercase tracking-wider text-[#0F172A]">
                Team Principal &amp; Identity
              </h2>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1D4ED8]">
                Team Principal Name
              </label>
              <input
                value={principalName}
                onChange={(e) => setPrincipalName(e.target.value)}
                className="broadcast-input"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1D4ED8]">
                  Principal Email
                </label>
                <input
                  value={principalEmail}
                  onChange={(e) => setPrincipalEmail(e.target.value)}
                  className="broadcast-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1D4ED8]">
                  Contact Phone
                </label>
                <input
                  value={principalPhone}
                  onChange={(e) => setPrincipalPhone(e.target.value)}
                  className="broadcast-input"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#1D4ED8]">
                Franchise Motto
              </label>
              <input
                value={motto}
                onChange={(e) => setMotto(e.target.value)}
                className="broadcast-input"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="broadcast-btn-primary w-full"
            >
              <Save className="h-4 w-4" />
              <span>Save Principal Profile</span>
            </button>
          </form>

          {/* Coaching & Support Staff */}
          <div className="broadcast-card space-y-4 p-5 lg:col-span-7">
            <div className="flex items-center gap-2 border-b border-[#1D4ED8]/70 pb-3">
              <UserCheck className="h-4 w-4 text-[#1D4ED8]" />
              <h2 className="text-sm font-black uppercase tracking-wider text-[#0F172A]">
                Coaching &amp; Support Staff ({staff.length})
              </h2>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {staff.map((member, idx) => (
                <div
                  key={`${member.name}-${idx}`}
                  className="broadcast-panel flex items-center justify-between px-3.5 py-3"
                >
                  <div>
                    <p className="text-xs font-bold text-[#0F172A]">{member.name}</p>
                    <p className="text-[11px] font-semibold text-[#1D4ED8]">
                      {member.role}
                    </p>
                    <p className="text-[10px] text-[#1D4ED8]">
                      Experience: {member.experience}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveStaff(idx)}
                    className="rounded-lg p-1.5 text-[#1D4ED8] hover:bg-[#DC2626]/10 hover:text-[#DC2626]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <form
              onSubmit={handleAddStaff}
              className="grid grid-cols-1 gap-2 border-t border-[#1D4ED8]/60 pt-3 sm:grid-cols-4"
            >
              <input
                required
                value={coachName}
                onChange={(e) => setCoachName(e.target.value)}
                placeholder="Staff Name"
                className="broadcast-input text-xs"
              />
              <input
                required
                value={coachRole}
                onChange={(e) => setCoachRole(e.target.value)}
                placeholder="Role (e.g. Fielding Coach)"
                className="broadcast-input text-xs"
              />
              <input
                value={coachExp}
                onChange={(e) => setCoachExp(e.target.value)}
                placeholder="Experience (e.g. 8 years)"
                className="broadcast-input text-xs"
              />
              <button type="submit" className="broadcast-btn-secondary text-xs">
                <Plus className="h-3.5 w-3.5" />
                <span>Add Staff</span>
              </button>
            </form>
          </div>
        </section>
      </main>

      {/* Resolve Duplicate Jersey Number Modal */}
      {jerseyModalPlayer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="resolve-jersey-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4 backdrop-blur-sm"
        >
          <div className="broadcast-card w-full max-w-md p-6">
            <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-3.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#EA580C]/40 bg-[#EA580C]/10 text-[#EA580C]">
                  <Hash className="h-4 w-4" />
                </span>
                <div>
                  <h3
                    id="resolve-jersey-title"
                    className="font-display text-base font-bold text-[#0F172A]"
                  >
                    Resolve Duplicate Jersey #
                  </h3>
                  <p className="text-xs text-[#64748B]">
                    {jerseyModalPlayer.name} · Current conflict: #
                    {jerseyModalPlayer.jersey_number ?? "--"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={jerseyBusy}
                onClick={() => setJerseyModalPlayer(null)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#EEF2F7] hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleResolveJerseySubmit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="new-jersey-input"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#334155]"
                >
                  New Unique Jersey Number (0 - 999)
                </label>
                <input
                  id="new-jersey-input"
                  type="number"
                  min={0}
                  max={999}
                  required
                  value={jerseyNewValue}
                  onChange={(e) => {
                    setJerseyNewValue(e.target.value);
                    setJerseyError(null);
                  }}
                  className="broadcast-input font-mono text-base font-bold"
                  placeholder="Enter unique number"
                />

                {availableJerseySuggestions.length > 0 && (
                  <div className="mt-2.5">
                    <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                      Available Squad Numbers
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {availableJerseySuggestions.map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => {
                            setJerseyNewValue(String(num));
                            setJerseyError(null);
                          }}
                          className={`rounded-md border px-2.5 py-1 font-mono text-xs font-bold transition ${
                            jerseyNewValue === String(num)
                              ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                              : "border-[#E2E8F0] bg-[#EEF2F7] text-[#0F172A] hover:border-[#1D4ED8]"
                          }`}
                        >
                          #{num}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="jersey-reason-input"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#334155]"
                >
                  Audit Reason
                </label>
                <input
                  id="jersey-reason-input"
                  type="text"
                  maxLength={240}
                  value={jerseyReason}
                  onChange={(e) => setJerseyReason(e.target.value)}
                  className="broadcast-input text-xs"
                  placeholder="Reason recorded in jersey_number_changes"
                />
              </div>

              {jerseyError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/10 px-3 py-2 text-xs font-semibold text-[#DC2626]"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{jerseyError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={jerseyBusy}
                  onClick={() => setJerseyModalPlayer(null)}
                  className="broadcast-btn-secondary min-h-[40px] text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={jerseyBusy || !canEditDuplicateJerseys}
                  className="broadcast-btn-primary min-h-[40px] text-xs"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{jerseyBusy ? "Saving..." : "Save Unique Jersey #"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}

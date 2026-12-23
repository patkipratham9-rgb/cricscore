"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  HardDrive,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Table2,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "framer-motion";
import {
  adminFadeSlideUp,
  AdminSkeletonShimmer,
  adminStaggerContainer,
  AnimatedCounter,
} from "@/components/AdminMotion";
import { AdminSessionGuard } from "@/components/AdminSessionGuard";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { Footer } from "@/components/Footer";
import { Navbar } from "@/components/Navbar";
import { apiFetch, OP_ADMIN_DATABASE } from "@/lib/client-api";
import { escapeCsvCell } from "@/lib/csv";
import { formatDateTimeIST } from "@/lib/date-ist";
import type {
  DatabaseInspectorPayload,
  InspectableTableName,
} from "@/lib/database-inspector.server";
import type { SessionPayload } from "@/types";

interface AdminDatabaseClientProps {
  session: SessionPayload;
  initialData: DatabaseInspectorPayload;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TABLE_LABELS: Record<InspectableTableName, string> = {
  users: "users",
  teams: "teams",
  players: "players",
  matches: "matches",
  player_match_stats: "player_match_stats",
  player_tournament_records: "player_tournament_records",
  auction_bids: "auction_bids",
};

const BADGE_COLUMNS = new Set([
  "role",
  "status",
  "registration_status",
  "auction_status",
]);

function getBadgeStyle(val: string): string {
  const upper = val.toUpperCase();
  if (["ADMIN", "LIVE", "ON_BLOCK", "PENDING", "TOSS"].includes(upper)) {
    return "border-[#EA580C]/40 bg-[#EA580C]/10 text-[#EA580C]";
  }
  if (["CONTROLLER", "SOLD", "APPROVED", "WON", "COMPLETED", "ACTIVE"].includes(upper)) {
    return "border-[#059669]/40 bg-[#059669]/10 text-[#059669]";
  }
  if (["TEAM", "UPCOMING", "BATTER", "BOWLER", "ALL_ROUNDER", "WICKET_KEEPER"].includes(upper)) {
    return "border-[#1D4ED8]/35 bg-[#1D4ED8]/10 text-[#1D4ED8]";
  }
  if (["REJECTED", "UNSOLD", "CANCELLED", "ABANDONED", "UNDONE"].includes(upper)) {
    return "border-[#DC2626]/40 bg-[#DC2626]/10 text-[#DC2626]";
  }
  return "border-[#E2E8F0] bg-[#EEF2F7] text-[#64748B]";
}

function isMonoColumn(column: string): boolean {
  return (
    column === "id" ||
    column.endsWith("_id") ||
    column.endsWith("_at") ||
    column.includes("runs") ||
    column.includes("wickets") ||
    column.includes("overs") ||
    column.includes("price") ||
    column.includes("purse") ||
    column.includes("amount") ||
    column.includes("count") ||
    column.includes("points") ||
    column.includes("score") ||
    column.includes("rate") ||
    column.includes("number") ||
    column.includes("limit") ||
    column.includes("balls") ||
    column.includes("fours") ||
    column.includes("sixes") ||
    column.includes("attempts") ||
    column.includes("played") ||
    column.includes("won") ||
    column.includes("lost") ||
    column === "best_bowling"
  );
}

function formatCellValue(column: string, value: unknown): string {
  if (value === null || value === undefined || value === "") {
    return "-";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (typeof value === "number") {
    if (
      column.includes("price") ||
      column.includes("purse") ||
      column.includes("amount") ||
      column.includes("increment")
    ) {
      return `₹${value.toLocaleString("en-IN")}`;
    }
    return value.toLocaleString("en-IN");
  }
  if (typeof value === "string") {
    if (column.endsWith("_at") && !Number.isNaN(Date.parse(value))) {
      return formatDateTimeIST(value, { includeSeconds: true });
    }
    return value;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function AdminDatabaseClient({
  session,
  initialData,
}: AdminDatabaseClientProps) {
  const [data, setData] = useState<DatabaseInspectorPayload>(initialData);
  const [selectedTable, setSelectedTable] = useState<InspectableTableName>(
    initialData.selectedTable
  );
  const [limit, setLimit] = useState<number | "all">(initialData.limit);
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function fetchTableState(
    nextTable: InspectableTableName,
    nextLimit: number | "all"
  ) {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch(OP_ADMIN_DATABASE, {
        method: "GET",
        query: { table: nextTable, limit: nextLimit },
      });
      const json = (await res.json()) as DatabaseInspectorPayload & { error?: string };
      if (!res.ok) {
        setErrorMsg(json.error || "Unable to inspect database.");
        return;
      }
      setData(json);
      setSelectedTable(json.selectedTable);
      setLimit(json.limit);
      setSearchQuery("");
    } catch {
      setErrorMsg("Network error while querying database status.");
    } finally {
      setLoading(false);
    }
  }

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.rows;
    return data.rows.filter((row) =>
      data.columns.some((col) => {
        const val = row[col];
        if (val === null || val === undefined) return false;
        return String(val).toLowerCase().includes(q);
      })
    );
  }, [data.rows, data.columns, searchQuery]);

  async function handleCopyId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard unavailable
    }
  }

  function handleExportCsv() {
    if (filteredRows.length === 0) return;
    const header = data.columns.map(escapeCsvCell).join(",");
    const lines = filteredRows.map((row) =>
      data.columns
        .map((col) => escapeCsvCell(formatCellValue(col, row[col])))
        .join(",")
    );
    const csv = "\uFEFF" + [header, ...lines].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cricscore-${selectedTable}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const totalRows = data.tableCounts.reduce((acc, item) => acc + item.count, 0);

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F6FA] text-[#0F172A]">
      <Navbar session={session} />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        <Breadcrumbs
          items={[
            { label: "Home", href: "/dashboard" },
            { label: "Admin Command Panel", href: "/admin" },
            { label: "Database Inspector" },
          ]}
        />

        <AdminSessionGuard
          sessionExp={session.exp}
          nextPath="/admin/database"
        />

        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E8F0] pb-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#EA580C]/40 bg-[#EA580C]/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#EA580C]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Admin 2FA Only
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#059669]/40 bg-[#059669]/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#059669]">
                <Lock className="h-3.5 w-3.5" />
                Read-Only Inspection
              </span>
            </div>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#0F172A] sm:text-3xl">
              Database Status &amp; Table Inspector
            </h1>
            <p className="mt-1 text-sm text-[#64748B]">
              Live server-side PostgreSQL health, storage bucket verification, and scrubbed table previews.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/admin"
              className="broadcast-btn-secondary px-3.5 py-2 text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Admin
            </Link>
            <button
              type="button"
              disabled={loading}
              onClick={() => fetchTableState(selectedTable, limit)}
              className="broadcast-btn-primary px-4 py-2 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              {loading ? "Refreshing..." : "Refresh Live Status"}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#DC2626]/40 bg-[#DC2626]/10 px-4 py-3 text-sm font-medium text-[#DC2626]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Connection & Storage Status Cards */}
        <section className="grid gap-4 lg:grid-cols-2">
          {/* Supabase PostgreSQL Connection Status */}
          <div className="broadcast-card p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] text-[#1D4ED8]">
                  <Database className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-[#0F172A]">
                    Supabase PostgreSQL Connection
                  </h2>
                  <p className="font-mono text-[11px] text-[#64748B]">
                    Server-Side Encrypted PostgreSQL Connection
                  </p>
                </div>
              </div>

              {data.supabase.connected ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#059669]/40 bg-[#059669]/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#059669]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Connected
                </span>
              ) : data.supabase.configured ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#DC2626]/40 bg-[#DC2626]/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#DC2626]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Error
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#EA580C]/40 bg-[#EA580C]/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#EA580C]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Fallback Active
                </span>
              )}
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  Active Engine
                </div>
                <div className="mt-1 truncate font-mono text-xs font-bold text-[#0F172A]">
                  {data.provider}
                </div>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  Query Latency
                </div>
                <div className="mt-1 font-mono text-xs font-bold tabular-nums text-[#059669]">
                  {data.supabase.latencyMs !== null ? `${data.supabase.latencyMs} ms` : "-"}
                </div>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  Total Rows
                </div>
                <div className="mt-1 font-mono text-xs font-bold tabular-nums text-[#0F172A]">
                  {totalRows.toLocaleString("en-IN")}
                </div>
              </div>
            </div>

            {!data.supabase.connected && data.supabase.error && (
              <div className="mt-3 rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] px-3 py-2 text-xs text-[#334155]">
                <span>{data.supabase.error}</span>
              </div>
            )}
          </div>

          {/* Storage Bucket Check (player-photos) */}
          <div className="broadcast-card p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] text-[#059669]">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-[#0F172A]">
                    Storage Bucket Check
                  </h2>
                  <p className="font-mono text-[11px] text-[#64748B]">
                    bucket: {data.storage.bucket}
                  </p>
                </div>
              </div>

              {data.storage.status === "AVAILABLE" ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#059669]/40 bg-[#059669]/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#059669]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Available
                </span>
              ) : data.storage.status === "FALLBACK" ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#EA580C]/40 bg-[#EA580C]/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#EA580C]">
                  Fallback
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[#DC2626]/40 bg-[#DC2626]/10 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#DC2626]">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {data.storage.status}
                </span>
              )}
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  Access
                </div>
                <div className="mt-1 font-mono text-xs font-bold text-[#0F172A]">
                  {data.storage.isPublic ? "PUBLIC" : "PROXY"}
                </div>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  Max File Size
                </div>
                <div className="mt-1 font-mono text-xs font-bold tabular-nums text-[#0F172A]">
                  {data.storage.fileSizeLimitBytes
                    ? `${Math.round(data.storage.fileSizeLimitBytes / (1024 * 1024))} MB`
                    : "5 MB"}
                </div>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                  Objects
                </div>
                <div className="mt-1 font-mono text-xs font-bold tabular-nums text-[#059669]">
                  {data.storage.objectCount !== null
                    ? data.storage.objectCount.toLocaleString("en-IN")
                    : "-"}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live Row Counts Grid */}
        <section className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
              Live Table Row Counts
            </h2>
            <span className="font-mono text-[11px] text-[#64748B]">
              Select any table to inspect records below
            </span>
          </div>

          <motion.div
            variants={prefersReducedMotion ? undefined : adminStaggerContainer}
            initial={prefersReducedMotion ? false : "hidden"}
            animate="visible"
            className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7"
          >
            {data.tableCounts.map((item) => {
              const isSelected = item.table === selectedTable;
              return (
                <motion.button
                  key={item.table}
                  variants={prefersReducedMotion ? undefined : adminFadeSlideUp}
                  type="button"
                  onClick={() => fetchTableState(item.table, limit)}
                  className={`relative group flex flex-col items-start justify-between rounded-xl border p-3.5 text-left transition ${
                    isSelected
                      ? "border-[#1D4ED8] bg-[#1D4ED8]/10 shadow-[0_2px_10px_rgba(29,78,216,0.12)]"
                      : "border-[#E2E8F0] bg-[#FFFFFF] shadow-[0_2px_12px_rgba(15,23,42,0.06)] hover:border-[#1D4ED8]/50 hover:bg-[#EEF2F7]/50"
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="db-active-table-ring"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 460, damping: 36 }
                      }
                      className="pointer-events-none absolute inset-0 rounded-xl border-2 border-[#1D4ED8]"
                    />
                  )}
                  <span
                    className={`w-full truncate font-mono text-[11px] font-semibold ${
                      isSelected ? "text-[#1D4ED8]" : "text-[#334155]"
                    }`}
                    title={item.table}
                  >
                    {TABLE_LABELS[item.table]}
                  </span>
                  <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#0F172A]">
                    <AnimatedCounter value={item.count} />
                  </div>
                  <span
                    className={`mt-1 text-[10px] font-bold uppercase tracking-wider ${
                      item.error
                        ? "text-[#DC2626]"
                        : isSelected
                          ? "text-[#1D4ED8]"
                          : "text-[#64748B]"
                    }`}
                  >
                    {item.error ? "Error" : isSelected ? "Active" : "Rows"}
                  </span>
                </motion.button>
              );
            })}
          </motion.div>
        </section>

        {/* Read-Only Table Switcher & Record Preview */}
        <section className="broadcast-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] p-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#EEF2F7] text-[#1D4ED8]">
                <Table2 className="h-4 w-4" />
              </div>
              <div>
                <h2 className="font-mono text-sm font-bold text-[#0F172A]">
                  public.{selectedTable}
                </h2>
                <p className="text-xs text-[#64748B]">
                  {searchQuery
                    ? `Matched ${filteredRows.length} of ${data.rows.length} loaded records`
                    : limit === "all"
                      ? `Showing all ${data.rows.length} records (read-only)`
                      : `Showing ${data.rows.length} of up to ${limit} recent records (read-only)`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter rows..."
                  aria-label="Filter table rows"
                  className="w-44 rounded-lg border border-[#E2E8F0] bg-[#F4F6FA] py-1.5 pl-8 pr-7 text-xs text-[#0F172A] placeholder-[#64748B] transition focus:w-56 focus:border-[#1D4ED8] focus:bg-[#FFFFFF] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear filter"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <select
                aria-label="Preview row limit"
                value={String(limit)}
                onChange={(e) => {
                  const val = e.target.value;
                  const next: number | "all" =
                    val === "all" ? "all" : Number.parseInt(val, 10);
                  fetchTableState(selectedTable, next);
                }}
                className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs font-semibold text-[#0F172A] focus:border-[#1D4ED8] focus:outline-none"
              >
                <option value="all">All rows</option>
                <option value="10">10 rows</option>
                <option value="20">20 rows</option>
                <option value="50">50 rows</option>
                <option value="100">100 rows</option>
              </select>

              <button
                type="button"
                disabled={filteredRows.length === 0}
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#0F172A] transition hover:border-[#1D4ED8]/50 hover:bg-[#EEF2F7] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download className="h-3.5 w-3.5 text-[#1D4ED8]" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {/* Records Table */}
          {loading ? (
            <div className="p-4">
              <AdminSkeletonShimmer rows={5} />
            </div>
          ) : (
          <div className="overflow-x-auto">
            {filteredRows.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="font-mono text-sm font-semibold text-[#0F172A]">
                  {searchQuery
                    ? `No matching records for "${searchQuery}" in ${selectedTable}`
                    : `0 records found in ${selectedTable}`}
                </p>
                <p className="mt-1 text-xs text-[#64748B]">
                  {searchQuery
                    ? "Try clearing the filter or switching to another table."
                    : "New records created via the Admin, Registration, Auction, or Controller consoles will appear here immediately."}
                </p>
              </div>
            ) : (
              <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-[#E2E8F0] bg-[#F4F6FA] text-[10px] uppercase tracking-wider text-[#64748B]">
                    {data.columns.map((col) => (
                      <th
                        key={col}
                        className="whitespace-nowrap px-4 py-3 font-mono font-bold"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredRows.map((row, idx) => (
                    <motion.tr
                      key={String(row.id ?? row.player_id ?? idx)}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: prefersReducedMotion ? 0 : 0.16,
                        delay: prefersReducedMotion ? 0 : Math.min(idx * 0.02, 0.25),
                      }}
                      className="transition hover:bg-[#EEF2F7]/65"
                    >
                      {data.columns.map((col) => {
                        const raw = row[col];
                        const formatted = formatCellValue(col, raw);
                        const mono = isMonoColumn(col);
                        const isUuid = typeof raw === "string" && UUID_REGEX.test(raw);
                        const isBadge = BADGE_COLUMNS.has(col) && typeof raw === "string" && raw.length > 0;

                        return (
                          <td
                            key={col}
                            className={`max-w-[240px] whitespace-nowrap px-4 py-2.5 ${
                              mono ? "font-mono tabular-nums text-[#0F172A]" : "text-[#334155]"
                            }`}
                            title={formatted}
                          >
                            {typeof raw === "boolean" ? (
                              <span
                                className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                  raw
                                    ? "border-[#059669]/40 bg-[#059669]/10 text-[#059669]"
                                    : "border-[#E2E8F0] bg-[#EEF2F7] text-[#64748B]"
                                }`}
                              >
                                {formatted}
                              </span>
                            ) : isBadge ? (
                              <span
                                className={`inline-flex rounded border px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${getBadgeStyle(raw)}`}
                              >
                                {raw}
                              </span>
                            ) : isUuid ? (
                              <button
                                type="button"
                                onClick={() => handleCopyId(raw)}
                                title={`Click to copy full ID: ${raw}`}
                                className="inline-flex items-center gap-1.5 rounded border border-[#E2E8F0] bg-[#F4F6FA] px-2 py-0.5 font-mono text-[11px] text-[#334155] transition hover:border-[#1D4ED8]/50 hover:text-[#1D4ED8]"
                              >
                                <span>{`${raw.slice(0, 8)}…${raw.slice(-4)}`}</span>
                                {copiedId === raw ? (
                                  <Check className="h-3 w-3 text-[#059669]" />
                                ) : (
                                  <Copy className="h-3 w-3 text-[#64748B]" />
                                )}
                              </button>
                            ) : (
                              <span className="block truncate">{formatted}</span>
                            )}
                          </td>
                        );
                      })}
                    </motion.tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          )}
        </section>
      </main>

      <Footer />
    </div>
  );
}

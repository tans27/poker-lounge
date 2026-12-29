import { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
  BarChart3,
  Calendar,
  Check,
  Coins,
  Copy,
  Crown,
  Flame,
  Medal,
  Trophy,
  Users,
} from "lucide-react";
import type { TextKey } from "../lib/i18n.ts";
import type { MonthlyUserReportRow } from "../../shared/types.ts";
import { computeMinimalTransfers } from "../../shared/settlement.ts";
import { useLang } from "../contexts/LanguageContext.tsx";

interface MonthlyReportPanelProps {
  rows: MonthlyUserReportRow[];
  loading: boolean;
  month: string;
  recentMonths: string[];
  onMonthChange: (month: string) => void;
  currentUserId?: string;
}

type ReportSortKey = "pnl" | "hands" | "tables" | "buyIn";

const SORT_OPTIONS: Array<{ key: ReportSortKey; label: TextKey | "PnL" | "Buy-In" }> = [
  { key: "pnl", label: "PnL" },
  { key: "hands", label: "Hands" },
  { key: "tables", label: "Tables played" },
  { key: "buyIn", label: "Buy-In" },
];

function isRowActive(row: MonthlyUserReportRow): boolean {
  return row.tablesJoined > 0 || row.handsPlayed > 0;
}

function formatSignedChips(value: number): string {
  if (value > 0) return `+${value.toLocaleString()}`;
  return value.toLocaleString();
}

function getInitials(username: string): string {
  const clean = username.trim();
  if (!clean) return "?";
  return clean.slice(0, 2).toUpperCase();
}

function getPnlPillClass(pnl: number): string {
  if (pnl > 0) {
    return "bg-emerald-500/15 border-emerald-500/35 text-emerald-400";
  }
  if (pnl < 0) {
    return "bg-rose-500/15 border-rose-500/35 text-rose-400";
  }
  return "bg-slate-800/80 border-slate-700 text-slate-400";
}

function getRankBadgeClass(rank: number): string {
  if (rank === 1) {
    return "bg-amber-500/20 border-amber-400/50 text-amber-300";
  }
  if (rank === 2) {
    return "bg-slate-300/15 border-slate-400/40 text-slate-200";
  }
  if (rank === 3) {
    return "bg-orange-500/15 border-orange-400/40 text-orange-300";
  }
  return "bg-[#0b0f14] border-slate-800 text-slate-400";
}

export function MonthlyReportPanel({
  rows,
  loading,
  month,
  recentMonths,
  onMonthChange,
  currentUserId,
}: MonthlyReportPanelProps) {
  const { t } = useLang();
  const [sortBy, setSortBy] = useState<ReportSortKey>("pnl");
  const [onlyActive, setOnlyActive] = useState(false);
  const [copiedSettle, setCopiedSettle] = useState(false);

  const activePlayers = useMemo(() => rows.filter(isRowActive), [rows]);

  const totals = useMemo(() => {
    let tablesJoined = 0;
    let handsPlayed = 0;
    let totalBuyIn = 0;
    let netPnl = 0;
    for (const r of rows) {
      tablesJoined += r.tablesJoined;
      handsPlayed += r.handsPlayed;
      totalBuyIn += r.totalBuyIn;
      netPnl += r.pnl;
    }
    const avgHands = activePlayers.length > 0 ? Math.round(handsPlayed / activePlayers.length) : 0;
    return { tablesJoined, handsPlayed, totalBuyIn, netPnl, avgHands };
  }, [rows, activePlayers.length]);

  const topPodium = useMemo(() => {
    return [...activePlayers]
      .sort((a, b) => b.pnl - a.pnl || b.handsPlayed - a.handsPlayed || a.username.localeCompare(b.username))
      .slice(0, 3);
  }, [activePlayers]);

  const sortedRows = useMemo(() => {
    const filtered = onlyActive ? rows.filter(isRowActive) : [...rows];
    return filtered.sort((a, b) => {
      if (sortBy === "pnl") {
        const activeDiff = Number(isRowActive(b)) - Number(isRowActive(a));
        if (activeDiff !== 0) return activeDiff;
        if (b.pnl !== a.pnl) return b.pnl - a.pnl;
      } else if (sortBy === "hands") {
        if (b.handsPlayed !== a.handsPlayed) return b.handsPlayed - a.handsPlayed;
      } else if (sortBy === "tables") {
        if (b.tablesJoined !== a.tablesJoined) return b.tablesJoined - a.tablesJoined;
      } else if (sortBy === "buyIn") {
        if (b.totalBuyIn !== a.totalBuyIn) return b.totalBuyIn - a.totalBuyIn;
      }
      if (b.pnl !== a.pnl) return b.pnl - a.pnl;
      if (b.handsPlayed !== a.handsPlayed) return b.handsPlayed - a.handsPlayed;
      return a.username.localeCompare(b.username);
    });
  }, [rows, sortBy, onlyActive]);

  const maxAbsPnl = useMemo(
    () => Math.max(1, ...rows.map((r) => Math.abs(r.pnl))),
    [rows]
  );

  const displayedTotals = useMemo(() => {
    return sortedRows.reduce(
      (acc, r) => ({
        tablesJoined: acc.tablesJoined + r.tablesJoined,
        handsPlayed: acc.handsPlayed + r.handsPlayed,
        totalBuyIn: acc.totalBuyIn + r.totalBuyIn,
        pnl: acc.pnl + r.pnl,
      }),
      { tablesJoined: 0, handsPlayed: 0, totalBuyIn: 0, pnl: 0 }
    );
  }, [sortedRows]);

  const thisMonth = recentMonths[0];
  const lastMonth = recentMonths[1];
  const topLeader = topPodium[0];

  const transfers = useMemo(
    () =>
      computeMinimalTransfers(
        rows.map((r) => ({
          userId: r.userId,
          displayName: r.username,
          net: r.pnl,
        }))
      ),
    [rows]
  );

  const handleCopySettlement = async () => {
    if (transfers.length === 0) return;
    const periodLabel = month === "all" ? t("All time") : t("Month {month}", { month });
    const lines = [
      t("PokerLounge settlement ({period}):", { period: periodLabel }),
      ...transfers.map(
        (tr) => `- ${tr.fromDisplayName} -> ${tr.toDisplayName}: ${tr.amount.toLocaleString()}`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedSettle(true);
      window.setTimeout(() => setCopiedSettle(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Filter Controls Card */}
      <div className="rounded-2xl border border-slate-800 bg-[#121821] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <BarChart3 className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-white">
                {t("Monthly performance report")}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {t("{n} of {total} members have played", {
                  n: activePlayers.length,
                  total: rows.length || 13,
                })}
              </p>
            </div>
          </div>

          {/* Quick period pills + Month Select */}
          <div className="flex flex-wrap items-center gap-2">
            {thisMonth && (
              <button
                type="button"
                onClick={() => onMonthChange(thisMonth)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  month === thisMonth
                    ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300"
                    : "bg-[#0b0f14] border-slate-800 text-slate-300 hover:border-slate-700"
                }`}
              >
                {t("This month")}
              </button>
            )}
            {lastMonth && (
              <button
                type="button"
                onClick={() => onMonthChange(lastMonth)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                  month === lastMonth
                    ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300"
                    : "bg-[#0b0f14] border-slate-800 text-slate-300 hover:border-slate-700"
                }`}
              >
                {t("Last month")}
              </button>
            )}
            <button
              type="button"
              onClick={() => onMonthChange("all")}
              className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                month === "all"
                  ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300"
                  : "bg-[#0b0f14] border-slate-800 text-slate-300 hover:border-slate-700"
              }`}
            >
              {t("All time")}
            </button>

            <div className="flex items-center gap-1.5 rounded-xl bg-[#0b0f14] border border-slate-800 px-2.5 py-1">
              <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <select
                value={month}
                onChange={(e) => onMonthChange(e.target.value)}
                aria-label={t("Choose report month")}
                className="bg-transparent text-base sm:text-xs font-medium text-white focus:outline-none cursor-pointer"
              >
                <option value="all">{t("All time")}</option>
                {recentMonths.map((m) => (
                  <option key={m} value={m}>
                    {t("Month {month}", { month: m })}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Sort Controls & Active-only Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400 mr-1">{t("Sort by:")}</span>
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSortBy(opt.key)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                  sortBy === opt.key
                    ? "bg-slate-800 border-slate-600 text-white"
                    : "bg-transparent border-slate-800 text-slate-400 hover:text-slate-200"
                }`}
              >
                {opt.label === "PnL" || opt.label === "Buy-In" ? opt.label : t(opt.label)}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setOnlyActive((v) => !v)}
            className={`px-3 py-1 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              onlyActive
                ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300"
                : "bg-[#0b0f14] border-slate-800 text-slate-300 hover:border-slate-700"
            }`}
          >
            {t("Only people who played")}
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-800 bg-[#121821] p-3.5 sm:p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">{t("Table joins")}</span>
            <span className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
              <Users className="w-3.5 h-3.5 text-sky-400" />
            </span>
          </div>
          <p className="text-lg sm:text-2xl font-bold font-mono text-white">
            {totals.tablesJoined.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500">
            {t("{n}/{total} active members", {
              n: activePlayers.length,
              total: rows.length || 13,
            })}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#121821] p-3.5 sm:p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">{t("Total hands")}</span>
            <span className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <Flame className="w-3.5 h-3.5 text-emerald-400" />
            </span>
          </div>
          <p className="text-lg sm:text-2xl font-bold font-mono text-emerald-400">
            {totals.handsPlayed.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500">
            {t("Avg {n} hands / player", { n: totals.avgHands.toLocaleString() })}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#121821] p-3.5 sm:p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">{t("Total Buy-In")}</span>
            <span className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Coins className="w-3.5 h-3.5 text-amber-400" />
            </span>
          </div>
          <p className="text-lg sm:text-2xl font-bold font-mono text-white">
            {totals.totalBuyIn.toLocaleString()}
          </p>
          <p className="text-[11px] text-slate-500">{t("Total chips bought")}</p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#121821] p-3.5 sm:p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-slate-400">{t("Leader")}</span>
            <span className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Trophy className="w-3.5 h-3.5 text-amber-400" />
            </span>
          </div>
          <p className="text-base sm:text-xl font-bold font-mono text-amber-300 truncate">
            {topLeader ? topLeader.username : t("No data yet")}
          </p>
          <p className="text-[11px] text-slate-500 font-mono truncate">
            {topLeader
              ? t("{pnl} • {n} hands", {
                  pnl: formatSignedChips(topLeader.pnl),
                  n: topLeader.handsPlayed,
                })
              : t("No games yet")}
          </p>
        </div>
      </div>

      {/* Top 3 Podium */}
      {!loading && topPodium.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {topPodium.map((player, index) => {
            const rank = index + 1;
            const podiumAccent =
              rank === 1
                ? "border-amber-500/40 bg-amber-500/5"
                : rank === 2
                  ? "border-slate-500/40 bg-slate-500/5"
                  : "border-orange-500/35 bg-orange-500/5";
            const isSelf = currentUserId === player.userId;

            return (
              <div
                key={player.userId}
                className={`rounded-2xl border ${podiumAccent} bg-[#121821] p-3.5 flex items-center justify-between gap-3`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 font-mono text-xs font-bold ${getRankBadgeClass(rank)}`}
                  >
                    {rank === 1 ? (
                      <Crown className="w-4 h-4 text-amber-400" />
                    ) : (
                      <Medal
                        className={`w-4 h-4 ${
                          rank === 2 ? "text-slate-300" : "text-orange-400"
                        }`}
                      />
                    )}
                  </div>
                  <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-[11px] font-bold font-mono text-slate-200 shrink-0">
                    {getInitials(player.username)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-sm font-bold text-white truncate">
                        {player.username}
                      </span>
                      {isSelf && (
                        <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-[10px] font-semibold text-emerald-300">
                          {t("You")}
                        </span>
                      )}
                    </div>
                    {player.displayName !== player.username && (
                      <p className="text-[11px] text-slate-400 truncate">
                        {player.displayName}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {t("{tables} tables • {hands} hands", {
                        tables: player.tablesJoined,
                        hands: player.handsPlayed,
                      })}
                    </p>
                  </div>
                </div>

                <span
                  className={`px-2.5 py-1 rounded-xl border font-mono text-xs font-bold shrink-0 ${getPnlPillClass(player.pnl)}`}
                >
                  {formatSignedChips(player.pnl)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Loading Skeleton */}
      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-slate-800 bg-[#121821] p-4 animate-pulse flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-slate-800" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-24 rounded bg-slate-800" />
                  <div className="h-2.5 w-32 rounded bg-slate-800/80" />
                </div>
              </div>
              <div className="h-6 w-20 rounded-xl bg-slate-800" />
            </div>
          ))}
        </div>
      ) : sortedRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 bg-[#121821] p-8 text-center space-y-3">
          <p className="text-sm font-medium text-slate-300">
            {onlyActive
              ? t("Nobody has played in this period.")
              : t("No report data yet.")}
          </p>
          {onlyActive && (
            <button
              type="button"
              onClick={() => setOnlyActive(false)}
              className="inline-flex items-center px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
            >
              {t("Show all {n} members", { n: rows.length || 13 })}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile Leaderboard Cards */}
          <div className="sm:hidden space-y-2.5">
            {sortedRows.map((r, idx) => {
              const rank = idx + 1;
              const active = isRowActive(r);
              const isSelf = currentUserId === r.userId;
              const barWidthPct =
                r.pnl !== 0
                  ? Math.max(4, Math.round((Math.abs(r.pnl) / maxAbsPnl) * 100))
                  : 0;

              return (
                <div
                  key={r.userId}
                  className={`rounded-2xl border p-3.5 space-y-2.5 transition bg-[#121821] ${
                    isSelf
                      ? "border-emerald-500/50 ring-1 ring-emerald-500/25"
                      : "border-slate-800"
                  } ${!active ? "opacity-65" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg border flex items-center justify-center font-mono text-[11px] font-bold shrink-0 ${getRankBadgeClass(rank)}`}
                      >
                        #{rank}
                      </span>
                      <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-[11px] font-bold font-mono text-slate-200 shrink-0">
                        {getInitials(r.username)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-sm font-bold text-white truncate">
                            {r.username}
                          </span>
                          {isSelf && (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-[10px] font-semibold text-emerald-300">
                              {t("You")}
                            </span>
                          )}
                          {!active && (
                            <span className="px-1.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] text-slate-400">
                              {t("Not played")}
                            </span>
                          )}
                        </div>
                        {r.displayName !== r.username && (
                          <span className="text-[11px] text-slate-400 block truncate">
                            {r.displayName}
                          </span>
                        )}
                      </div>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-xl border font-mono text-xs font-bold shrink-0 ${getPnlPillClass(r.pnl)}`}
                    >
                      {formatSignedChips(r.pnl)}
                    </span>
                  </div>

                  {/* Proportional PnL Bar */}
                  <div className="w-full h-1.5 rounded-full bg-slate-800/80 overflow-hidden">
                    {barWidthPct > 0 && (
                      <div
                        className={`h-full rounded-full transition-all ${
                          r.pnl > 0 ? "bg-emerald-500" : "bg-rose-500"
                        }`}
                        style={{ width: `${barWidthPct}%` }}
                      />
                    )}
                  </div>

                  {/* Compact Stat Strip */}
                  <div className="grid grid-cols-3 gap-2 text-[11px] bg-[#0b0f14] rounded-xl p-2 border border-slate-800/80">
                    <div>
                      <span className="text-slate-500 block">{t("Tables")}</span>
                      <span className="font-mono font-semibold text-slate-200">
                        {r.tablesJoined}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">{t("Hands")}</span>
                      <span className="font-mono font-semibold text-slate-200">
                        {r.handsPlayed}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Buy-In</span>
                      <span className="font-mono font-semibold text-slate-200">
                        {r.totalBuyIn.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Leaderboard Table */}
          <div className="hidden sm:block rounded-2xl border border-slate-800 bg-[#121821] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-slate-400 border-b border-slate-800 bg-[#0b0f14]/60">
                    <th className="px-4 py-3 w-16">{t("Rank")}</th>
                    <th className="px-3 py-3">{t("Member")}</th>
                    <th className="px-3 py-3 text-right">{t("Tables played")}</th>
                    <th className="px-3 py-3 text-right">{t("Hands")}</th>
                    <th className="px-3 py-3 text-right">{t("Total Buy-In")}</th>
                    <th className="px-3 py-3 w-40">{t("PnL chart")}</th>
                    <th className="px-4 py-3 text-right">{t("PnL (Net)")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.map((r, idx) => {
                    const rank = idx + 1;
                    const active = isRowActive(r);
                    const isSelf = currentUserId === r.userId;
                    const barWidthPct =
                      r.pnl !== 0
                        ? Math.max(4, Math.round((Math.abs(r.pnl) / maxAbsPnl) * 100))
                        : 0;

                    return (
                      <tr
                        key={r.userId}
                        className={`border-b border-slate-800/60 transition ${
                          isSelf
                            ? "bg-emerald-500/5 hover:bg-emerald-500/10"
                            : "hover:bg-slate-800/25"
                        } ${!active ? "opacity-65" : ""}`}
                      >
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center justify-center w-7 h-7 rounded-lg border font-mono text-[11px] font-bold ${getRankBadgeClass(rank)}`}
                          >
                            #{rank}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-[10px] font-bold font-mono text-slate-200 shrink-0">
                              {getInitials(r.username)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-white">
                                  {r.username}
                                </span>
                                {isSelf && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-[10px] font-semibold text-emerald-300">
                                    {t("You")}
                                  </span>
                                )}
                                {!active && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] text-slate-400">
                                    {t("Not played")}
                                  </span>
                                )}
                              </div>
                              {r.displayName !== r.username && (
                                <span className="text-[11px] text-slate-400 block">
                                  {r.displayName}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-slate-200">
                          {r.tablesJoined}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-slate-200">
                          {r.handsPlayed}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-slate-300">
                          {r.totalBuyIn.toLocaleString()}
                        </td>
                        <td className="px-3 py-3">
                          <div className="w-full h-1.5 rounded-full bg-slate-800/80 overflow-hidden">
                            {barWidthPct > 0 && (
                              <div
                                className={`h-full rounded-full transition-all ${
                                  r.pnl > 0 ? "bg-emerald-500" : "bg-rose-500"
                                }`}
                                style={{ width: `${barWidthPct}%` }}
                              />
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-lg border font-mono font-bold ${getPnlPillClass(r.pnl)}`}
                          >
                            {formatSignedChips(r.pnl)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-[#0b0f14]/60 border-t border-slate-800 font-semibold text-slate-300">
                    <td className="px-4 py-3" colSpan={2}>
                      {t("Total ({n} members)", { n: sortedRows.length })}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-white">
                      {displayedTotals.tablesJoined.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-emerald-400">
                      {displayedTotals.handsPlayed.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-white">
                      {displayedTotals.totalBuyIn.toLocaleString()}
                    </td>
                    <td className="px-3 py-3" />
                    <td className="px-4 py-3 text-right font-mono">
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-lg border font-bold ${getPnlPillClass(displayedTotals.pnl)}`}
                      >
                        {formatSignedChips(displayedTotals.pnl)}
                      </span>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Monthly Minimal Settlement Transfers */}
      {!loading && transfers.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-[#121821] p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                <ArrowRightLeft className="w-4 h-4 text-amber-400" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  {t("Settlement for {period}: suggested transfers", {
                    period: month === "all" ? t("all time") : t("month {month}", { month }),
                  })}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {t("Only {n} transfers needed to settle everything", { n: transfers.length })}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopySettlement}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-200 cursor-pointer transition"
            >
              {copiedSettle ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{t("Copied")}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>{t("Copy")}</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {transfers.map((t, idx) => (
              <div
                key={`${t.fromUserId}-${t.toUserId}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-xl bg-[#0b0f14] border border-slate-800 px-3 py-2.5 text-xs"
              >
                <div className="flex items-center gap-1.5 min-w-0 truncate">
                  <span className="font-mono font-bold text-rose-400 truncate">
                    {t.fromDisplayName}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                  <span className="font-mono font-bold text-emerald-400 truncate">
                    {t.toDisplayName}
                  </span>
                </div>
                <span className="font-mono font-bold text-amber-300 shrink-0">
                  {t.amount.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

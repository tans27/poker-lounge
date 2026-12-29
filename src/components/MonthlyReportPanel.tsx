import { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowRightLeft,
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
import { Portrait } from "./Cover.tsx";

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

function getPnlPillClass(pnl: number): string {
  if (pnl > 0) {
    return "bg-good/15 border-good/35 text-good";
  }
  if (pnl < 0) {
    return "bg-bad/15 border-bad/35 text-bad";
  }
  return "bg-well border-line text-ink-2";
}

function getRankBadgeClass(rank: number): string {
  if (rank === 1) {
    return "bg-warn/12 border-warn/35 text-warn";
  }
  if (rank === 2) {
    return "bg-well border-line text-ink";
  }
  if (rank === 3) {
    return "bg-well border-line text-ink-2";
  }
  return "bg-well border-line text-ink-2";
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
      <div className="rounded-2xl paper p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div>
              <h2 className="text-lg sm:text-xl font-normal leading-tight text-ink">
                {t("Monthly performance report")}
              </h2>
              <p className="text-xs text-ink-2 mt-0.5">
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
                className={`px-2.5 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                  month === thisMonth
                    ? "bg-key border-key text-on-key"
                    : "bg-well border-line text-ink-2"
                }`}
              >
                {t("This month")}
              </button>
            )}
            {lastMonth && (
              <button
                type="button"
                onClick={() => onMonthChange(lastMonth)}
                className={`px-2.5 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                  month === lastMonth
                    ? "bg-key border-key text-on-key"
                    : "bg-well border-line text-ink-2"
                }`}
              >
                {t("Last month")}
              </button>
            )}
            <button
              type="button"
              onClick={() => onMonthChange("all")}
              className={`px-2.5 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                month === "all"
                  ? "bg-key border-key text-on-key"
                  : "bg-well border-line text-ink-2"
              }`}
            >
              {t("All time")}
            </button>

            <div className="flex items-center gap-1.5 rounded-xl bg-well border border-line px-2.5 py-1">
              <Calendar className="w-3.5 h-3.5 text-good shrink-0" />
              <select
                value={month}
                onChange={(e) => onMonthChange(e.target.value)}
                aria-label={t("Choose report month")}
                className="bg-transparent text-base sm:text-xs font-medium text-ink focus:outline-none cursor-pointer"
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
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-ink-2 mr-1">{t("Sort by:")}</span>
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSortBy(opt.key)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition cursor-pointer ${
                  sortBy === opt.key
                    ? "bg-key border-key text-on-key"
                    : "bg-transparent border-line text-ink-2 hover:text-ink"
                }`}
              >
                {opt.label === "PnL" || opt.label === "Buy-In" ? opt.label : t(opt.label)}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setOnlyActive((v) => !v)}
            className={`px-3 py-1 rounded-full text-xs font-semibold border transition cursor-pointer ${
              onlyActive
                ? "bg-key border-key text-on-key"
                : "bg-well border-line text-ink-2"
            }`}
          >
            {t("Only people who played")}
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl paper p-3.5 sm:p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-ink-2">{t("Table joins")}</span>
            <span className="flex items-center justify-center shrink-0">
              <Users className="w-3.5 h-3.5 text-ink-3" />
            </span>
          </div>
          <p className="text-2xl font-display leading-tight text-ink truncate">
            {totals.tablesJoined.toLocaleString()}
          </p>
          <p className="text-[11px] text-ink-3">
            {t("{n}/{total} active members", {
              n: activePlayers.length,
              total: rows.length || 13,
            })}
          </p>
        </div>

        <div className="rounded-2xl paper p-3.5 sm:p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-ink-2">{t("Total hands")}</span>
            <span className="flex items-center justify-center shrink-0">
              <Flame className="w-3.5 h-3.5 text-ink-3" />
            </span>
          </div>
          <p className="text-2xl font-display leading-tight text-ink truncate">
            {totals.handsPlayed.toLocaleString()}
          </p>
          <p className="text-[11px] text-ink-3">
            {t("Avg {n} hands / player", { n: totals.avgHands.toLocaleString() })}
          </p>
        </div>

        <div className="rounded-2xl paper p-3.5 sm:p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-ink-2">{t("Total Buy-In")}</span>
            <span className="flex items-center justify-center shrink-0">
              <Coins className="w-3.5 h-3.5 text-ink-3" />
            </span>
          </div>
          <p className="text-2xl font-display leading-tight text-ink truncate">
            {totals.totalBuyIn.toLocaleString()}
          </p>
          <p className="text-[11px] text-ink-3">{t("Total chips bought")}</p>
        </div>

        <div className="rounded-2xl paper p-3.5 sm:p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-ink-2">{t("Leader")}</span>
            <span className="flex items-center justify-center shrink-0">
              <Trophy className="w-3.5 h-3.5 text-ink-3" />
            </span>
          </div>
          <p className="text-2xl font-display leading-tight text-ink truncate">
            {topLeader ? topLeader.username : t("No data yet")}
          </p>
          <p className="text-[11px] text-ink-3 font-mono truncate">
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
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {topPodium.map((player, index) => {
            const rank = index + 1;
            const podiumAccent =
              rank === 1
                ? "border-chip"
                : rank === 2
                  ? "border-line"
                  : "border-line";
            const isSelf = currentUserId === player.userId;

            return (
              <div
                key={player.userId}
                className={`rounded-2xl border ${podiumAccent} paper p-3.5 flex items-center justify-between gap-3`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 font-mono text-xs font-bold ${getRankBadgeClass(rank)}`}
                  >
                    {rank === 1 ? (
                      <Crown className="w-4 h-4 text-warn" />
                    ) : (
                      <Medal
                        className={`w-4 h-4 ${
                          rank === 2 ? "text-ink-2" : "text-warn"
                        }`}
                      />
                    )}
                  </div>
                  <Portrait name={player.username} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-sm font-bold text-ink truncate">
                        {player.username}
                      </span>
                      {isSelf && (
                        <span className="px-1.5 py-0.5 rounded-full bg-good/15 border border-good/35 text-[10px] font-semibold text-good">
                          {t("You")}
                        </span>
                      )}
                    </div>
                    {player.displayName !== player.username && (
                      <p className="text-[11px] text-ink-2 truncate">
                        {player.displayName}
                      </p>
                    )}
                    <p className="text-[11px] text-ink-3 mt-0.5">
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
              className="rounded-2xl paper p-4 animate-pulse flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-well" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-24 rounded bg-well" />
                  <div className="h-2.5 w-32 rounded bg-well" />
                </div>
              </div>
              <div className="h-6 w-20 rounded-xl bg-well" />
            </div>
          ))}
        </div>
      ) : sortedRows.length === 0 ? (
        <div className="rounded-2xl paper p-8 text-center space-y-3">
          <p className="text-sm font-medium text-ink-2">
            {onlyActive
              ? t("Nobody has played in this period.")
              : t("No report data yet.")}
          </p>
          {onlyActive && (
            <button
              type="button"
              onClick={() => setOnlyActive(false)}
              className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-key hover:bg-key-2 text-xs font-semibold text-on-key cursor-pointer"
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
                  className={`rounded-2xl border p-3.5 space-y-2.5 transition paper ${
                    isSelf
                      ? "border-good/35 ring-1 ring-good/35"
                      : "border-line"
                  } ${!active ? "opacity-65" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg border flex items-center justify-center font-mono text-[11px] font-bold shrink-0 ${getRankBadgeClass(rank)}`}
                      >
                        #{rank}
                      </span>
                      <Portrait name={r.username} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-sm font-bold text-ink truncate">
                            {r.username}
                          </span>
                          {isSelf && (
                            <span className="px-1.5 py-0.5 rounded-full bg-good/15 border border-good/35 text-[10px] font-semibold text-good">
                              {t("You")}
                            </span>
                          )}
                          {!active && (
                            <span className="px-1.5 py-0.5 rounded-full bg-well border border-line text-[10px] text-ink-2">
                              {t("Not played")}
                            </span>
                          )}
                        </div>
                        {r.displayName !== r.username && (
                          <span className="text-[11px] text-ink-2 block truncate">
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
                  <div className="w-full h-1.5 rounded-full bg-well overflow-hidden">
                    {barWidthPct > 0 && (
                      <div
                        className={`h-full rounded-full transition-all ${
                          r.pnl > 0 ? "bg-good" : "bg-danger"
                        }`}
                        style={{ width: `${barWidthPct}%` }}
                      />
                    )}
                  </div>

                  {/* Compact Stat Strip */}
                  <div className="grid grid-cols-3 gap-2 text-[11px] bg-well rounded-xl p-2 border border-line">
                    <div>
                      <span className="text-ink-3 block">{t("Tables")}</span>
                      <span className="font-mono font-semibold text-ink">
                        {r.tablesJoined}
                      </span>
                    </div>
                    <div>
                      <span className="text-ink-3 block">{t("Hands")}</span>
                      <span className="font-mono font-semibold text-ink">
                        {r.handsPlayed}
                      </span>
                    </div>
                    <div>
                      <span className="text-ink-3 block">Buy-In</span>
                      <span className="font-mono font-semibold text-ink">
                        {r.totalBuyIn.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Leaderboard Table */}
          <div className="hidden sm:block rounded-2xl paper overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-ink-2 border-b border-line bg-well">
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
                        className={`border-b border-line transition ${
                          isSelf
                            ? "bg-good/15 hover:bg-good/25"
                            : "hover:bg-well-2"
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
                            <Portrait name={r.username} />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-ink">
                                  {r.username}
                                </span>
                                {isSelf && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-good/15 border border-good/35 text-[10px] font-semibold text-good">
                                    {t("You")}
                                  </span>
                                )}
                                {!active && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-well border border-line text-[10px] text-ink-2">
                                    {t("Not played")}
                                  </span>
                                )}
                              </div>
                              {r.displayName !== r.username && (
                                <span className="text-[11px] text-ink-2 block">
                                  {r.displayName}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-ink">
                          {r.tablesJoined}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-ink">
                          {r.handsPlayed}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-ink-2">
                          {r.totalBuyIn.toLocaleString()}
                        </td>
                        <td className="px-3 py-3">
                          <div className="w-full h-1.5 rounded-full bg-well overflow-hidden">
                            {barWidthPct > 0 && (
                              <div
                                className={`h-full rounded-full transition-all ${
                                  r.pnl > 0 ? "bg-good" : "bg-danger"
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
                  <tr className="bg-well border-t border-line font-semibold text-ink-2">
                    <td className="px-4 py-3" colSpan={2}>
                      {t("Total ({n} members)", { n: sortedRows.length })}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-ink">
                      {displayedTotals.tablesJoined.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-good">
                      {displayedTotals.handsPlayed.toLocaleString()}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-ink">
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
        <div className="rounded-2xl paper p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-warn/12 border border-warn/35 flex items-center justify-center shrink-0">
                <ArrowRightLeft className="w-4 h-4 text-warn" />
              </div>
              <div>
                <h3 className="text-lg font-normal leading-tight text-ink">
                  {t("Settlement for {period}: suggested transfers", {
                    period: month === "all" ? t("all time") : t("month {month}", { month }),
                  })}
                </h3>
                <p className="text-[11px] text-ink-2">
                  {t("Only {n} transfers needed to settle everything", { n: transfers.length })}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopySettlement}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-well hover:bg-well-2 border border-line text-xs font-semibold text-ink cursor-pointer transition"
            >
              {copiedSettle ? (
                <>
                  <Check className="w-3.5 h-3.5 text-good" />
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
                className="flex items-center justify-between gap-2 rounded-xl bg-well border border-line px-3 py-2.5 text-xs"
              >
                <div className="flex items-center gap-1.5 min-w-0 truncate">
                  <span className="font-mono font-bold text-bad truncate">
                    {t.fromDisplayName}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-ink-3 shrink-0" />
                  <span className="font-mono font-bold text-good truncate">
                    {t.toDisplayName}
                  </span>
                </div>
                <span className="font-mono font-bold text-warn shrink-0">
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

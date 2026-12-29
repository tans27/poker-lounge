import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Spade,
  Plus,
  Users,
  Lock,
  Copy,
  Check,
  LogOut,
  UserCog,
  ArrowRight,
  History,
  ScrollText,
  BarChart3,
  AlertTriangle,
  RotateCcw,
} from "lucide-react";
import {
  PROVISIONED_REPORT_USERNAMES,
  type ActiveTableSummary,
  type AnteType,
  type HandHistoryRecord,
  type MonthlyUserReportRow,
  type TableLifecycleStatus,
  type UserTableHistoryItem,
} from "../../shared/types.ts";
import { formatCard } from "../../shared/cards.ts";
import { useAuth } from "../contexts/AuthContext.tsx";
import { apiFetch } from "../lib/api.ts";
import { formatChips, formatNetChips, formatStakesLabel } from "../lib/format.ts";
import { InstallPwaButton } from "../components/InstallPwaButton.tsx";
import { MonthlyReportPanel } from "../components/MonthlyReportPanel.tsx";
import { LanguageToggleButton } from "../components/LanguageToggleButton.tsx";
import { ThemeToggleButton } from "../components/ThemeToggleButton.tsx";
import { useLang } from "../contexts/LanguageContext.tsx";

const STAKE_PRESETS = [
  { label: "1/2", sb: 1, bb: 2, min: 40, max: 200 },
  { label: "5/10", sb: 5, bb: 10, min: 200, max: 1000 },
  { label: "10/20", sb: 10, bb: 20, min: 400, max: 2000 },
  { label: "25/50", sb: 25, bb: 50, min: 1000, max: 5000 },
  { label: "50/100", sb: 50, bb: 100, min: 2000, max: 10000 },
];

const TABLE_STATUS_BADGE: Record<
  TableLifecycleStatus,
  { label: "Active" | "Idle" | "Inactive"; className: string }
> = {
  active: {
    label: "Active",
    className: "bg-emerald-500/15 border-emerald-500/35 text-emerald-300",
  },
  idle: {
    label: "Idle",
    className: "bg-amber-500/15 border-amber-500/35 text-amber-300",
  },
  inactive: {
    label: "Inactive",
    className: "bg-slate-800 border-slate-700 text-slate-400",
  },
};

function getRecentMonths(): string[] {
  const months: string[] = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    months.push(`${yyyy}-${mm}`);
  }
  return months;
}

export function LobbyPage() {
  const { user, signOut, updateProfile, changePassword } = useAuth();
  const { lang, t, ts } = useLang();
  const navigate = useNavigate();

  const [tables, setTables] = useState<ActiveTableSummary[]>([]);
  const [historyTables, setHistoryTables] = useState<UserTableHistoryItem[]>([]);
  const [mainTab, setMainTab] = useState<"tables" | "history" | "report">("tables");

  // 13-User Monthly Report state
  const [reportMonth, setReportMonth] = useState<string>(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [reportRows, setReportRows] = useState<MonthlyUserReportRow[]>([]);
  const [reportLoading, setReportLoading] = useState(false);

  // Hand History Modal state
  const [handsModalTable, setHandsModalTable] = useState<UserTableHistoryItem | null>(null);
  const [handsList, setHandsList] = useState<HandHistoryRecord[]>([]);
  const [handsLoading, setHandsLoading] = useState(false);
  const [handsError, setHandsError] = useState<string | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modals
  const [createTableOpen, setCreateTableOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  // Create Table Form
  const [tblName, setTblName] = useState("Friday Night Hold'em");
  const [tblSb, setTblSb] = useState("10");
  const [tblBb, setTblBb] = useState("20");
  const [tblAnte, setTblAnte] = useState("0");
  const [tblAnteType, setTblAnteType] = useState<AnteType>("none");
  const [tblMinBuyIn, setTblMinBuyIn] = useState("400");
  const [tblMaxBuyIn, setTblMaxBuyIn] = useState("2000");
  const [tblMaxSeats, setTblMaxSeats] = useState("9");
  const [tblTimer, setTblTimer] = useState("30");
  const [tblBank, setTblBank] = useState("60");
  const [tblRabbit, setTblRabbit] = useState(true);
  const [tblPassword, setTblPassword] = useState("");

  // Profile Edit Form
  const [profileName, setProfileName] = useState(user?.displayName ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [dismissPwBanner, setDismissPwBanner] = useState(false);
  const [resetTarget, setResetTarget] = useState<string>(PROVISIONED_REPORT_USERNAMES[1] ?? "ndnghia");
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  const loadTablesAndHistory = useCallback(async () => {
    if (!user) return;
    try {
      const [tablesRes, historyRes] = await Promise.all([
        apiFetch<{ tables: ActiveTableSummary[] }>("/api/tables", user.token),
        apiFetch<{ tables: UserTableHistoryItem[] }>("/api/history/tables", user.token),
      ]);
      setTables(tablesRes.tables);
      setHistoryTables(historyRes.tables);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load lobby");
    }
  }, [user]);

  const openTableHands = async (item: UserTableHistoryItem) => {
    if (!user) return;
    setHandsModalTable(item);
    setHandsList([]);
    setHandsError(null);
    setHandsLoading(true);
    try {
      const res = await apiFetch<{ hands: HandHistoryRecord[] }>(
        `/api/tables/${encodeURIComponent(item.tableId)}/hands`,
        user.token
      );
      setHandsList(res.hands);
    } catch (err) {
      setHandsError(err instanceof Error ? err.message : "Failed to load hand history");
    } finally {
      setHandsLoading(false);
    }
  };

  const loadMonthlyReport = useCallback(async () => {
    if (!user) return;
    setReportLoading(true);
    try {
      const data = await apiFetch<{ month: string; rows: MonthlyUserReportRow[] }>(
        `/api/reports/monthly?month=${encodeURIComponent(reportMonth)}`,
        user.token
      );
      setReportRows(data.rows);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load monthly report");
    } finally {
      setReportLoading(false);
    }
  }, [user, reportMonth]);

  useEffect(() => {
    loadTablesAndHistory();
  }, [loadTablesAndHistory]);

  useEffect(() => {
    loadMonthlyReport();
  }, [loadMonthlyReport]);

  if (!user) return null;

  const openCreateTableWithDefaults = () => {
    setTblName(t("{name}'s Table", { name: user.displayName }));
    setCreateTableOpen(true);
  };

  const handleCreateTable = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const anteVal = Math.max(0, Number(tblAnte) || 0);
      const res = await apiFetch<{ table: ActiveTableSummary }>("/api/tables", user.token, {
        method: "POST",
        body: JSON.stringify({
          name: tblName,
          smallBlind: Number(tblSb) || 10,
          bigBlind: Number(tblBb) || 20,
          ante: anteVal,
          anteType: anteVal > 0 ? (tblAnteType === "none" ? "classic" : tblAnteType) : "none",
          minBuyIn: Number(tblMinBuyIn) || 400,
          maxBuyIn: Number(tblMaxBuyIn) || 2000,
          maxSeats: Number(tblMaxSeats) || 9,
          turnTimerSeconds: Number(tblTimer) || 30,
          timeBankSeconds: Number(tblBank) || 60,
          rabbitHuntEnabled: tblRabbit,
          password: tblPassword || undefined,
        }),
      });
      setCreateTableOpen(false);
      setTblPassword("");
      navigate(`/table/${res.table.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create table");
    }
  };

  return (
    <div className="min-h-screen bg-[#0b0f14] text-slate-100 flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 min-h-14 sm:min-h-16 pt-[env(safe-area-inset-top)] border-b border-slate-800 bg-[#121821] px-3 sm:px-6 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Spade className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="max-[440px]:hidden font-bold text-sm sm:text-base tracking-tight text-white truncate">
              PokerLounge
            </span>
            {user.isDev && (
              <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 font-semibold">
                Dev
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <LanguageToggleButton />
          <ThemeToggleButton />
          <InstallPwaButton />
          <button
            type="button"
            onClick={() => {
              setProfileName(user.displayName);
              setCurrentPassword("");
              setNewPassword("");
              setConfirmPassword("");
              setPwError(null);
              setPwSuccess(null);
              setResetError(null);
              setResetSuccess(null);
              setProfileOpen(true);
            }}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
          >
            <UserCog className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="max-w-[92px] sm:max-w-[160px] truncate">{user.displayName}</span>
          </button>
          <button
            type="button"
            onClick={() => signOut()}
            className="p-2 rounded-xl bg-slate-800/80 hover:bg-rose-950/60 text-slate-300 hover:text-rose-300 cursor-pointer"
            title={t("Sign Out")}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">
          {user.mustChangePassword && !dismissPwBanner && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 text-amber-200 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  {t(
                    "You are using the default password ({password}). Set a new one to protect your account!",
                    { password: "123456" }
                  )}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setProfileName(user.displayName);
                    setCurrentPassword("");
                    setNewPassword("");
                    setConfirmPassword("");
                    setPwError(null);
                    setPwSuccess(null);
                    setResetError(null);
                    setResetSuccess(null);
                    setProfileOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer transition"
                >
                  {t("Change password now")}
                </button>
                <button
                  type="button"
                  onClick={() => setDismissPwBanner(true)}
                  className="px-2 py-1 rounded-lg text-amber-300/80 hover:text-amber-200 hover:bg-amber-500/10 cursor-pointer"
                  aria-label={t("Dismiss")}
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300 flex justify-between items-center">
              <span>{ts(errorMsg)}</span>
              <button type="button" onClick={() => setErrorMsg(null)} className="underline cursor-pointer">
                {t("Dismiss")}
              </button>
            </div>
          )}

          {/* Header & Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
            <div className="w-full sm:w-auto flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setMainTab("tables")}
                className={`shrink-0 px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                  mainTab === "tables"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <span className="sm:hidden">{t("Tables ({n})", { n: tables.length })}</span>
                <span className="hidden sm:inline">{t("Active Tables ({n})", { n: tables.length })}</span>
              </button>
              <button
                type="button"
                onClick={() => setMainTab("history")}
                className={`shrink-0 flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                  mainTab === "history"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <History className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">{t("History ({n})", { n: historyTables.length })}</span>
                <span className="hidden sm:inline">{t("Table History ({n})", { n: historyTables.length })}</span>
              </button>
              <button
                type="button"
                onClick={() => setMainTab("report")}
                className={`shrink-0 flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                  mainTab === "report"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="sm:hidden">{t("Report")}</span>
                <span className="hidden sm:inline">{t("Monthly Report ({n})", { n: reportRows.length || 13 })}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={openCreateTableWithDefaults}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-950/50 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {t("Create Table")}
            </button>
          </div>

          {/* Active Tables Grid */}
          {mainTab === "tables" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {tables.length === 0 ? (
                <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-800 bg-[#121821]/50 p-10 text-center space-y-3">
                  <p className="text-sm text-slate-300 font-medium">{t("No active tables right now")}</p>
                  <p className="text-xs text-slate-500">
                    {t("Start a new table with your custom SB / BB / Ante and invite your friends!")}
                  </p>
                  <button
                    type="button"
                    onClick={openCreateTableWithDefaults}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> {t("Create First Table")}
                  </button>
                </div>
              ) : (
                tables.map((tbl) => {
                  const badge = TABLE_STATUS_BADGE[tbl.status] ?? TABLE_STATUS_BADGE.active;
                  return (
                    <div
                      key={tbl.id}
                      className="rounded-2xl border border-slate-800 bg-[#121821] p-4 flex flex-col justify-between gap-4 hover:border-slate-700 transition"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-bold text-white">{tbl.name}</h3>
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${badge.className}`}
                            >
                              {t(badge.label)}
                            </span>
                            {tbl.hasPassword && <Lock className="w-3.5 h-3.5 text-amber-400" />}
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">{t("Host: {name}", { name: tbl.hostName })}</p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs font-mono font-semibold text-emerald-300 shrink-0">
                          {formatStakesLabel(tbl.smallBlind, tbl.bigBlind, tbl.ante, tbl.anteType)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                        <span className="flex items-center gap-1.5 text-xs text-slate-400">
                          <Users className="w-3.5 h-3.5" />
                          {t("{online} online • {seated}/{max} seated", {
                            online: tbl.connectedCount ?? 0,
                            seated: tbl.seatedCount,
                            max: tbl.maxSeats,
                          })}
                        </span>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const link = `${window.location.origin}/table/${tbl.id}`;
                            navigator.clipboard.writeText(link);
                            setCopiedId(tbl.id);
                            setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                          title={t("Copy invite link")}
                        >
                          {copiedId === tbl.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/table/${tbl.id}`)}
                          className="flex items-center whitespace-nowrap gap-1 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                        >
                          {t("Join")} <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          )}

          {/* User Participated Tables & Hand History Tab */}
          {mainTab === "history" && (
            <div className="space-y-3">
              {historyTables.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-800 bg-[#121821]/50 p-10 text-center space-y-2">
                  <p className="text-sm text-slate-300 font-medium">
                    {t("You have not joined any table yet")}
                  </p>
                  <p className="text-xs text-slate-500">
                    {t("Tables you create or play at will show up here with their hands.")}
                  </p>
                </div>
              ) : (
                historyTables.map((item) => {
                  const badge = TABLE_STATUS_BADGE[item.status] ?? TABLE_STATUS_BADGE.inactive;
                  const vpipPct =
                    item.handsPlayed > 0
                      ? Math.round((item.vpipHands / item.handsPlayed) * 100)
                      : 0;
                  const pfrPct =
                    item.handsPlayed > 0
                      ? Math.round((item.pfrHands / item.handsPlayed) * 100)
                      : 0;
                  return (
                    <div
                      key={item.tableId}
                      className="rounded-2xl border border-slate-800 bg-[#121821] p-4 flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-bold text-white">{item.tableName}</h3>
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${badge.className}`}
                            >
                              {t(badge.label)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {t("Host: {name} • Last active: {time}", {
                              name: item.hostName,
                              time: new Date(item.lastActivityAt).toLocaleString(
                                lang === "vi" ? "vi-VN" : undefined
                              ),
                            })}
                          </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs font-mono text-emerald-300">
                          {formatStakesLabel(
                            item.smallBlind,
                            item.bigBlind,
                            item.ante,
                            item.anteType
                          )}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-[#0b0f14] rounded-xl p-2.5 border border-slate-800/80">
                        <div>
                          <span className="text-slate-500 block text-[10px]">Buy-In</span>
                          <span className="font-mono font-semibold text-slate-200">
                            {formatChips(item.totalBuyIn, item.bigBlind, false)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px]">{t("Net")}</span>
                          <span
                            className={`font-mono font-bold ${
                              item.netChips > 0
                                ? "text-emerald-400"
                                : item.netChips < 0
                                  ? "text-rose-400"
                                  : "text-slate-300"
                            }`}
                          >
                            {formatNetChips(item.netChips, item.bigBlind, false)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px]">{t("Hands")}</span>
                          <span className="font-mono font-semibold text-slate-200">
                            {item.handsPlayed}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px]">VPIP / PFR</span>
                          <span className="font-mono text-slate-300">
                            {vpipPct}% / {pfrPct}%
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openTableHands(item)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
                        >
                          <ScrollText className="w-3.5 h-3.5 text-sky-400" />
                          {t("View hands")}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/table/${item.tableId}`)}
                          className={`flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                            item.status === "inactive"
                              ? "bg-slate-800 hover:bg-slate-700 text-amber-300"
                              : "bg-emerald-600 hover:bg-emerald-500 text-white"
                          }`}
                        >
                          {item.status === "inactive" ? t("View table (read-only)") : t("Join")}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* 13-User Monthly Report Tab */}
          {mainTab === "report" && (
            <MonthlyReportPanel
              rows={reportRows}
              loading={reportLoading}
              month={reportMonth}
              recentMonths={getRecentMonths()}
              onMonthChange={setReportMonth}
              currentUserId={user.userId}
            />
          )}

        </main>

      {/* Create Table Modal */}
      {createTableOpen && (
        <div
          onClick={() => setCreateTableOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateTable}
            className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#121821] p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">{t("Create Poker Table")}</h3>
              <button
                type="button"
                onClick={() => setCreateTableOpen(false)}
                className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">{t("Table Name")}</label>
              <input
                type="text"
                required
                value={tblName}
                onChange={(e) => setTblName(e.target.value)}
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white"
              />
            </div>

            {/* Quick Stake Presets */}
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">{t("Quick Presets (SB/BB)")}</label>
              <div className="flex flex-wrap gap-1.5">
                {STAKE_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setTblSb(String(p.sb));
                      setTblBb(String(p.bb));
                      setTblMinBuyIn(String(p.min));
                      setTblMaxBuyIn(String(p.max));
                    }}
                    className="min-h-[36px] px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-95 text-xs font-mono font-semibold text-emerald-300 cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Small Blind</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  required
                  value={tblSb}
                  onChange={(e) => setTblSb(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Big Blind</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  required
                  value={tblBb}
                  onChange={(e) => setTblBb(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">{t("Ante (0 = none)")}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={tblAnte}
                  onChange={(e) => setTblAnte(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">{t("Ante Mode")}</label>
              <select
                value={Number(tblAnte) > 0 && tblAnteType === "none" ? "classic" : tblAnteType}
                onChange={(e) => setTblAnteType(e.target.value as AnteType)}
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white"
              >
                <option value="none">{t("No Ante")}</option>
                <option value="classic">{t("Classic Ante (each player posts)")}</option>
                <option value="bb_ante">{t("Big Blind Ante (BB posts once)")}</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">{t("Min Buy-In")}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={tblMinBuyIn}
                  onChange={(e) => setTblMinBuyIn(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">{t("Max Buy-In")}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={tblMaxBuyIn}
                  onChange={(e) => setTblMaxBuyIn(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">{t("Seats (2–10)")}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={2}
                  max={10}
                  value={tblMaxSeats}
                  onChange={(e) => setTblMaxSeats(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">{t("Turn Timer (s)")}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={10}
                  max={120}
                  value={tblTimer}
                  onChange={(e) => setTblTimer(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">{t("Time Bank (s)")}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={300}
                  value={tblBank}
                  onChange={(e) => setTblBank(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                {t("Table Password (optional)")}
              </label>
              <input
                type="password"
                value={tblPassword}
                onChange={(e) => setTblPassword(e.target.value)}
                placeholder={t("Leave blank for open link")}
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white"
              />
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer py-1">
              <input
                type="checkbox"
                checked={tblRabbit}
                onChange={(e) => setTblRabbit(e.target.checked)}
                className="accent-emerald-500 w-4 h-4"
              />
              {t("Enable Rabbit Hunting")}
            </label>

            <button
              type="submit"
              className="w-full min-h-[46px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white text-sm font-bold cursor-pointer"
            >
              {t("Launch Table")}
            </button>
          </form>
        </div>
      )}

      {/* Hand History by Table Modal */}
      {handsModalTable && (
        <div
          onClick={() => setHandsModalTable(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-[#121821] p-5 sm:p-6 space-y-4 shadow-2xl max-h-[88vh] flex flex-col"
          >
            <div className="flex items-start justify-between gap-2 shrink-0">
              <div>
                <h3 className="text-base font-bold text-white">
                  {t("Hand History — {name}", { name: handsModalTable.tableName })}
                </h3>
                <p className="text-xs text-slate-400">
                  {t("{stakes} • last {n} hands", {
                    stakes: formatStakesLabel(
                      handsModalTable.smallBlind,
                      handsModalTable.bigBlind,
                      handsModalTable.ante,
                      handsModalTable.anteType
                    ),
                    n: handsList.length,
                  })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHandsModalTable(null)}
                className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-1">
              {handsLoading ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  {t("Loading hand history...")}
                </div>
              ) : handsError ? (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-300">
                  {ts(handsError)}
                </div>
              ) : handsList.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  {t("No hands have been dealt at this table.")}
                </div>
              ) : (
                handsList.map((hand) => (
                  <div
                    key={hand.handNumber}
                    className="rounded-xl border border-slate-800 bg-[#0b0f14] p-3.5 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-bold text-emerald-300">
                        Hand #{hand.handNumber}
                      </span>
                      <span className="font-mono text-amber-300 font-semibold">
                        Pot: {hand.potTotal.toLocaleString()}
                      </span>
                    </div>

                    {hand.board.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-slate-500">Board:</span>
                        <span className="font-mono text-slate-200 bg-slate-900 px-2 py-0.5 rounded">
                          {hand.board.map(formatCard).join(" ")}
                        </span>
                      </div>
                    )}

                    <p className="text-slate-200 font-medium">{ts(hand.summary)}</p>

                    {hand.actions.length > 0 && (
                      <details className="text-[11px] text-slate-400">
                        <summary className="cursor-pointer hover:text-slate-200 select-none">
                          {t("{n} actions", { n: hand.actions.length })}
                        </summary>
                        <div className="mt-1.5 space-y-0.5 pl-2 border-l border-slate-800 font-mono">
                          {hand.actions.map((a, idx) => (
                            <div key={idx}>
                              <span className="text-slate-500 uppercase">[{a.street}]</span>{" "}
                              <span className="text-slate-200">{a.displayName}</span>:{" "}
                              <span className="text-emerald-300">{a.action}</span>
                              {a.amount > 0 ? ` ${a.amount}` : ""}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Profile & Change Password Modal */}
      {profileOpen && (
        <div
          onClick={() => setProfileOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-800 bg-[#121821] p-6 space-y-5 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">{t("Profile & Security")}</h3>
              <button
                type="button"
                onClick={() => setProfileOpen(false)}
                className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await updateProfile(profileName);
                setProfileOpen(false);
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs text-slate-300 mb-1">{t("Display Name")}</label>
                <input
                  type="text"
                  required
                  maxLength={32}
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[42px] py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold cursor-pointer"
              >
                {t("Save display name")}
              </button>
            </form>

            {!user.isDev && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setPwError(null);
                  setPwSuccess(null);
                  if (newPassword.length < 6) {
                    setPwError("New password must have at least 6 characters");
                    return;
                  }
                  if (newPassword !== confirmPassword) {
                    setPwError("New passwords do not match");
                    return;
                  }
                  setPwSubmitting(true);
                  try {
                    await changePassword(currentPassword, newPassword);
                    setCurrentPassword("");
                    setNewPassword("");
                    setConfirmPassword("");
                    setPwSuccess("Password changed!");
                  } catch (err) {
                    setPwError(err instanceof Error ? err.message : "Password change failed");
                  } finally {
                    setPwSubmitting(false);
                  }
                }}
                className="space-y-3 pt-4 border-t border-slate-800"
              >
                <h4 className="text-sm font-semibold text-white">{t("Change password")}</h4>
                {pwError && (
                  <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
                    {ts(pwError)}
                  </div>
                )}
                {pwSuccess && (
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-300">
                    {ts(pwSuccess)}
                  </div>
                )}
                <div>
                  <label className="block text-xs text-slate-300 mb-1">{t("Current password")}</label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {t("New password (at least 6 characters)")}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">{t("Confirm new password")}</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={pwSubmitting}
                  className="w-full min-h-[42px] py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-white text-sm font-semibold cursor-pointer"
                >
                  {pwSubmitting ? t("Updating...") : t("Change password")}
                </button>
              </form>
            )}

            {user.isAdmin && !user.isDev && (
              <div className="space-y-3 pt-4 border-t border-slate-800">
                <div className="flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-amber-400 shrink-0" />
                  <h4 className="text-sm font-semibold text-white">{t("Admin: reset password")}</h4>
                </div>
                <p className="text-[11px] text-slate-400">
                  {t("Set a member's password back to {password} when they forget it.", {
                    password: "123456",
                  })}
                </p>
                {resetError && (
                  <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
                    {ts(resetError)}
                  </div>
                )}
                {resetSuccess && (
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-300">
                    {t("Password of {name} was reset to {password}", {
                      name: resetSuccess,
                      password: "123456",
                    })}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <select
                    value={resetTarget}
                    onChange={(e) => setResetTarget(e.target.value)}
                    aria-label={t("Choose the account to reset")}
                    className="flex-1 rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2 text-base sm:text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                  >
                    {PROVISIONED_REPORT_USERNAMES.map((uname) => (
                      <option key={uname} value={uname}>
                        {uname}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={resetSubmitting}
                    onClick={async () => {
                      setResetError(null);
                      setResetSuccess(null);
                      setResetSubmitting(true);
                      try {
                        await apiFetch<{ ok: boolean }>("/api/admin/reset-password", user.token, {
                          method: "POST",
                          body: JSON.stringify({ targetUsername: resetTarget }),
                        });
                        setResetSuccess(resetTarget);
                      } catch (err) {
                        setResetError(
                          err instanceof Error ? err.message : "Password reset failed"
                        );
                      } finally {
                        setResetSubmitting(false);
                      }
                    }}
                    className="px-3 py-2 min-h-[38px] rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    {resetSubmitting ? t("Resetting...") : t("Reset to {password}", { password: "123456" })}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

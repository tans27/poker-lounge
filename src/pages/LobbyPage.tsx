import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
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
  Camera,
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
import { useAuth } from "../contexts/AuthContext.tsx";
import { apiFetch } from "../lib/api.ts";
import { formatChips, formatNetChips, formatStakesLabel } from "../lib/format.ts";
import { InstallPwaButton } from "../components/InstallPwaButton.tsx";
import { MonthlyReportPanel } from "../components/MonthlyReportPanel.tsx";
import { LanguageToggleButton } from "../components/LanguageToggleButton.tsx";
import { AVATAR_EMOJIS, avatarEmoji, cleanAvatar, LETTER_AVATAR } from "../../shared/avatar.ts";
import { companionId, type CompanionId } from "../../shared/companion.ts";
import { CompanionPicker } from "../components/Companion.tsx";
import { makeAvatarImage, uploadAvatarImage } from "../lib/avatarImage.ts";
import { usePersistedFlag } from "../lib/usePersistedFlag.ts";
import { ANTE_TYPES, anteForType } from "../lib/anteTypes.ts";
import { Button } from "../components/ui/Button.tsx";
import { Dialog, Notice } from "../components/ui/Dialog.tsx";
import { Segmented, Switch, TextField } from "../components/ui/Field.tsx";
import { Select } from "../components/ui/Select.tsx";
import { HandReplay } from "../components/HandReplay.tsx";
import { HandRow } from "../components/HandRow.tsx";
import { Cover, Portrait } from "../components/Cover.tsx";
import { ThemeToggleButton } from "../components/ThemeToggleButton.tsx";
import { useLang } from "../contexts/LanguageContext.tsx";

const TABLES_REFRESH_MS = 10_000;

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
    className: "bg-good/15 border-good/35 text-good",
  },
  idle: {
    label: "Idle",
    className: "bg-warn/12 border-warn/35 text-warn",
  },
  inactive: {
    label: "Inactive",
    className: "bg-well border-line text-ink-2",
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
  const [fourColorDeck] = usePersistedFlag("four_color");
  const [replayHand, setReplayHand] = useState<HandHistoryRecord | null>(null);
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
  const [profileAvatar, setProfileAvatar] = useState(LETTER_AVATAR);
  const [profileCompanion, setProfileCompanion] = useState<CompanionId | null>(null);
  /** Chosen but not saved yet; wins over `profileAvatar`. */
  const [profilePhoto, setProfilePhoto] = useState<Blob | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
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

  // Keep the table list fresh, but only while someone is looking at it
  useEffect(() => {
    if (!user) return;
    let stopped = false;
    const refresh = async () => {
      if (document.hidden) return;
      try {
        const res = await apiFetch<{ tables: ActiveTableSummary[] }>("/api/tables", user.token);
        if (!stopped) setTables(res.tables);
      } catch {
        // Keep the last list; the next refresh tries again
      }
    };
    const id = window.setInterval(refresh, TABLES_REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [user]);

  useEffect(() => {
    if (!profilePhoto) return;
    const url = URL.createObjectURL(profilePhoto);
    setPhotoPreview(url);
    return () => {
      setPhotoPreview(null);
      URL.revokeObjectURL(url);
    };
  }, [profilePhoto]);

  useEffect(() => {
    loadMonthlyReport();
  }, [loadMonthlyReport]);

  if (!user) return null;

  const openProfile = () => {
    setProfileName(user.displayName);
    setProfileAvatar(cleanAvatar(user.avatarUrl) ?? LETTER_AVATAR);
    setProfileCompanion(companionId(user.companion));
    setProfilePhoto(null);
    setProfileError(null);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPwError(null);
    setPwSuccess(null);
    setResetError(null);
    setResetSuccess(null);
    setProfileOpen(true);
  };

  const handlePickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setProfileError(null);
    try {
      setProfilePhoto(await makeAvatarImage(file));
    } catch (err) {
      setProfileError((err as Error).message);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSaving(true);
    try {
      const avatar = profilePhoto
        ? await uploadAvatarImage(profilePhoto, user.token)
        : profileAvatar;
      await updateProfile(profileName, avatar, profileCompanion);
      setProfileOpen(false);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setProfileSaving(false);
    }
  };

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
    <div className="min-h-dvh bg-ground felt-ground text-ink flex flex-col">
      {/* Top Navbar */}
      <header className="min-h-14 sm:min-h-16 pt-[env(safe-area-inset-top)] px-3 sm:px-6 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-good/15 border border-good/35 flex items-center justify-center text-good">
            <Spade className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="max-[440px]:hidden font-display text-xl sm:text-2xl text-ink truncate">
              PokerLounge
            </span>
            {user.isDev && (
              <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-warn/12 border border-warn/35 text-warn font-semibold">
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
            onClick={openProfile}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-well hover:bg-well-2 text-xs font-medium text-ink cursor-pointer"
          >
            <UserCog className="w-3.5 h-3.5 text-good shrink-0" />
            <span className="max-w-[92px] sm:max-w-[160px] truncate">{user.displayName}</span>
          </button>
          <button
            type="button"
            onClick={() => signOut()}
            className="inline-flex items-center justify-center p-2 rounded-full bg-well hover:bg-bad/15 text-ink-2 hover:text-bad cursor-pointer"
            title={t("Sign Out")}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-5">
          {user.mustChangePassword && !dismissPwBanner && (
            <div className="rounded-2xl bg-warn/12 border border-warn/35 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 text-warn min-w-0">
                <AlertTriangle className="w-4 h-4 text-warn shrink-0" />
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
                  onClick={openProfile}
                  className="px-3 py-1.5 rounded-full bg-chip hover:bg-chip-2 text-chip-ink font-bold text-xs cursor-pointer transition"
                >
                  {t("Change password now")}
                </button>
                <button
                  type="button"
                  onClick={() => setDismissPwBanner(true)}
                  className="px-2 py-1 rounded-full text-warn hover:text-warn hover:bg-warn/12 cursor-pointer"
                  aria-label={t("Dismiss")}
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-bad/15 border border-bad/35 px-4 py-2.5 text-xs text-bad flex justify-between items-center">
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
                className={`shrink-0 px-2.5 sm:px-3.5 py-2 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap transition cursor-pointer ${
                  mainTab === "tables"
                    ? "bg-key text-on-key"
                    : "bg-well text-ink-2 hover:text-ink"
                }`}
              >
                <span className="sm:hidden">{t("Tables ({n})", { n: tables.length })}</span>
                <span className="hidden sm:inline">{t("Active Tables ({n})", { n: tables.length })}</span>
              </button>
              <button
                type="button"
                onClick={() => setMainTab("history")}
                className={`shrink-0 flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap transition cursor-pointer ${
                  mainTab === "history"
                    ? "bg-key text-on-key"
                    : "bg-well text-ink-2 hover:text-ink"
                }`}
              >
                <History className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">{t("History ({n})", { n: historyTables.length })}</span>
                <span className="hidden sm:inline">{t("Table History ({n})", { n: historyTables.length })}</span>
              </button>
              <button
                type="button"
                onClick={() => setMainTab("report")}
                className={`shrink-0 flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap transition cursor-pointer ${
                  mainTab === "report"
                    ? "bg-key text-on-key"
                    : "bg-well text-ink-2 hover:text-ink"
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">{t("Report")}</span>
                <span className="hidden sm:inline">{t("Monthly Report ({n})", { n: reportRows.length || 13 })}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={openCreateTableWithDefaults}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-key hover:bg-key-2 text-on-key text-xs font-bold transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {t("Create Table")}
            </button>
          </div>

          {/* Active Tables Grid */}
          {mainTab === "tables" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {tables.length === 0 ? (
                <div className="md:col-span-2 rounded-2xl paper p-10 text-center space-y-3">
                  <p className="text-sm text-ink-2 font-medium">{t("No active tables right now")}</p>
                  <p className="text-xs text-ink-3">
                    {t("Start a new table with your custom SB / BB / Ante and invite your friends!")}
                  </p>
                  <button
                    type="button"
                    onClick={openCreateTableWithDefaults}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-key hover:bg-key-2 text-xs font-semibold text-on-key cursor-pointer"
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
                      className="rounded-2xl paper p-4 flex flex-col justify-between gap-4 transition"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <Cover id={tbl.id} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
                            <h3 className="text-xl font-normal leading-tight text-ink">{tbl.name}</h3>
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${badge.className}`}
                            >
                              {t(badge.label)}
                            </span>
                            {tbl.hasPassword && <Lock className="w-3.5 h-3.5 text-warn" />}
                          </div>
                          <p className="text-xs text-ink-2 mt-0.5">{t("Host: {name}", { name: tbl.hostName })}</p>
                        </div>
                        <span className="font-display text-xl leading-tight text-ink shrink-0">
                          {formatStakesLabel(tbl.smallBlind, tbl.bigBlind, tbl.ante, tbl.anteType)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-line">
                        <span className="flex items-center gap-1.5 text-xs text-ink-2">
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
                          className="inline-flex items-center justify-center p-2 rounded-full bg-well hover:bg-well-2 text-ink-2 cursor-pointer"
                          title={t("Copy invite link")}
                        >
                          {copiedId === tbl.id ? (
                            <Check className="w-3.5 h-3.5 text-good" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/table/${tbl.id}`)}
                          className="flex items-center whitespace-nowrap gap-1 px-3.5 py-1.5 rounded-full bg-key hover:bg-key-2 text-xs font-semibold text-on-key cursor-pointer"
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
                <div className="rounded-2xl paper p-10 text-center space-y-2">
                  <p className="text-sm text-ink-2 font-medium">
                    {t("You have not joined any table yet")}
                  </p>
                  <p className="text-xs text-ink-3">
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
                      className="rounded-2xl paper p-4 flex flex-col gap-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <Cover id={item.tableId} />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-x-2 gap-y-1 flex-wrap">
                            <h3 className="text-xl font-normal leading-tight text-ink">{item.tableName}</h3>
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${badge.className}`}
                            >
                              {t(badge.label)}
                            </span>
                          </div>
                          <p className="text-xs text-ink-2 mt-0.5">
                            {t("Host: {name} • {time}", {
                              name: item.hostName,
                              time: new Date(item.lastActivityAt).toLocaleDateString(
                                lang === "vi" ? "vi-VN" : "en-GB"
                              ),
                            })}
                          </p>
                        </div>
                        <span className="font-display text-xl leading-tight text-ink shrink-0">
                          {formatStakesLabel(
                            item.smallBlind,
                            item.bigBlind,
                            item.ante,
                            item.anteType
                          )}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-well rounded-xl p-2.5 border border-line">
                        <div>
                          <span className="text-ink-3 block text-[10px]">Buy-In</span>
                          <span className="font-mono font-semibold text-ink">
                            {formatChips(item.totalBuyIn, item.bigBlind, false)}
                          </span>
                        </div>
                        <div>
                          <span className="text-ink-3 block text-[10px]">{t("Net")}</span>
                          <span
                            className={`font-mono font-bold ${
                              item.netChips > 0
                                ? "text-good"
                                : item.netChips < 0
                                  ? "text-bad"
                                  : "text-ink-2"
                            }`}
                          >
                            {formatNetChips(item.netChips, item.bigBlind, false)}
                          </span>
                        </div>
                        <div>
                          <span className="text-ink-3 block text-[10px]">{t("Hands")}</span>
                          <span className="font-mono font-semibold text-ink">
                            {item.handsPlayed}
                          </span>
                        </div>
                        <div>
                          <span className="text-ink-3 block text-[10px]">VPIP / PFR</span>
                          <span className="font-mono text-ink-2">
                            {vpipPct}% / {pfrPct}%
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openTableHands(item)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-well hover:bg-well-2 text-xs font-semibold text-ink cursor-pointer"
                        >
                          <ScrollText className="w-3.5 h-3.5 text-link" />
                          {t("View hands")}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/table/${item.tableId}`)}
                          className={`flex items-center gap-1 px-3.5 py-1.5 rounded-full text-xs font-semibold cursor-pointer ${
                            item.status === "inactive"
                              ? "bg-well hover:bg-well-2 text-warn"
                              : "bg-key hover:bg-key-2 text-on-key"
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

      {createTableOpen && (
        <Dialog
          title={t("Create Poker Table")}
          width="md"
          onClose={() => setCreateTableOpen(false)}
          onSubmit={handleCreateTable}
          footer={
            <Button type="submit" size="lg" className="w-full">
              {t("Launch Table")}
            </Button>
          }
        >
          <TextField label={t("Table Name")} required value={tblName} onChange={setTblName} />

          <div role="group" aria-label={t("Quick Presets (SB/BB)")}>
            <span className="block mb-1.5 text-[13px] leading-4 text-ink-2">
              {t("Quick Presets (SB/BB)")}
            </span>
            <div className="grid grid-cols-5 gap-1.5">
              {STAKE_PRESETS.map((p) => (
                <Button
                  key={p.label}
                  size="sm"
                  variant={tblSb === String(p.sb) && tblBb === String(p.bb) ? "primary" : "quiet"}
                  className="px-0!"
                  onClick={() => {
                    setTblSb(String(p.sb));
                    setTblBb(String(p.bb));
                    setTblMinBuyIn(String(p.min));
                    setTblMaxBuyIn(String(p.max));
                  }}
                >
                  {p.label}
                </Button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <TextField label="Small Blind" type="number" min={1} required value={tblSb} onChange={setTblSb} />
            <TextField label="Big Blind" type="number" min={1} required value={tblBb} onChange={setTblBb} />
            <TextField label="Ante" type="number" min={0} value={tblAnte} onChange={setTblAnte} />
          </div>

          <Segmented
            label={t("Who posts the ante")}
            value={Number(tblAnte) > 0 ? (tblAnteType === "none" ? "classic" : tblAnteType) : "none"}
            options={ANTE_TYPES.map((o) => ({ value: o.value, label: t(o.label) }))}
            onChange={(type) => {
              setTblAnteType(type);
              setTblAnte(anteForType(type, tblAnte, tblBb));
            }}
          />

          <div className="grid grid-cols-3 gap-2.5">
            <TextField label={t("Min Buy-In")} type="number" min={1} value={tblMinBuyIn} onChange={setTblMinBuyIn} />
            <TextField label={t("Max Buy-In")} type="number" min={1} value={tblMaxBuyIn} onChange={setTblMaxBuyIn} />
            <TextField label={t("Seats (2–10)")} type="number" min={2} max={10} value={tblMaxSeats} onChange={setTblMaxSeats} />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <TextField label={t("Turn Timer (s)")} type="number" min={10} max={120} value={tblTimer} onChange={setTblTimer} />
            <TextField label={t("Time Bank (s)")} type="number" min={0} max={300} value={tblBank} onChange={setTblBank} />
          </div>

          <TextField
            label={t("Table Password (optional)")}
            type="password"
            autoComplete="new-password"
            value={tblPassword}
            onChange={setTblPassword}
            placeholder={t("Leave blank for open link")}
          />

          <Switch label={t("Enable Rabbit Hunting")} checked={tblRabbit} onChange={setTblRabbit} />
        </Dialog>
      )}

      {handsModalTable && (
        <Dialog
          title={handsModalTable.tableName}
          subtitle={t("{stakes} • last {n} hands", {
            stakes: formatStakesLabel(
              handsModalTable.smallBlind,
              handsModalTable.bigBlind,
              handsModalTable.ante,
              handsModalTable.anteType
            ),
            n: handsList.length,
          })}
          width="md"
          onClose={() => setHandsModalTable(null)}
        >
          {handsLoading ? (
            <p className="py-10 text-center text-sm text-ink-2">{t("Loading hand history...")}</p>
          ) : handsError ? (
            <Notice tone="bad">{ts(handsError)}</Notice>
          ) : handsList.length === 0 ? (
            <p className="py-10 text-center text-sm text-ink-2">
              {t("No hands have been dealt at this table.")}
            </p>
          ) : (
            <div className="space-y-2">
              {handsList.map((hand) => (
                <HandRow key={hand.handNumber} hand={hand} onReplay={setReplayHand} />
              ))}
            </div>
          )}
        </Dialog>
      )}

      {replayHand && (
        <HandReplay
          key={replayHand.handNumber}
          hand={replayHand}
          hands={handsList}
          onChangeHand={setReplayHand}
          currentUserId={user.userId}
          showBB={false}
          fourColorDeck={fourColorDeck}
          isViewerTurn={false}
          onClose={() => setReplayHand(null)}
        />
      )}

      {profileOpen && (
        <Dialog title={t("Profile & Security")} onClose={() => setProfileOpen(false)}>
          <form onSubmit={handleSaveProfile} className="space-y-4">
            {profileError && <Notice tone="bad">{ts(profileError)}</Notice>}
            <TextField
              label={t("Display Name")}
              required
              maxLength={32}
              value={profileName}
              onChange={setProfileName}
            />
            <div role="group" aria-label={t("Avatar")}>
              <span className="block text-[13px] leading-4 text-ink-2 mb-1.5">{t("Avatar")}</span>
              <div className="flex items-center gap-4 mb-3">
                <Portrait
                  name={profileName}
                  avatar={profileAvatar}
                  preview={photoPreview}
                  className="w-16 h-16 text-4xl"
                />
                <Button variant="quiet" onClick={() => photoInputRef.current?.click()}>
                  <Camera className="w-4 h-4" />
                  {t("Upload photo")}
                </Button>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    handlePickPhoto(e.target.files?.[0]);
                    // The same file can be picked again
                    e.target.value = "";
                  }}
                />
              </div>
              <div className="grid grid-cols-6 gap-2 justify-items-center">
                {[LETTER_AVATAR, ...AVATAR_EMOJIS.map((e) => `emoji:${e}`)].map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setProfileAvatar(value);
                      setProfilePhoto(null);
                    }}
                    aria-label={avatarEmoji(value) ?? t("First letter")}
                    aria-pressed={!profilePhoto && profileAvatar === value}
                    className={`rounded-full p-[3px] border-2 cursor-pointer ${
                      !profilePhoto && profileAvatar === value ? "border-ink" : "border-transparent"
                    }`}
                  >
                    <Portrait name={profileName} avatar={value} className="w-9 h-9 text-xl" />
                  </button>
                ))}
              </div>
            </div>
            <CompanionPicker value={profileCompanion} onChange={setProfileCompanion} />
            <Button type="submit" size="lg" className="w-full" disabled={profileSaving}>
              {t("Save profile")}
            </Button>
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
              className="space-y-4 pt-5 border-t border-line"
            >
              <h3 className="text-xl leading-tight text-ink">{t("Change password")}</h3>
              {pwError && <Notice tone="bad">{ts(pwError)}</Notice>}
              {pwSuccess && <Notice tone="good">{ts(pwSuccess)}</Notice>}
              <TextField
                label={t("Current password")}
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={setCurrentPassword}
              />
              <TextField
                label={t("New password (at least 6 characters)")}
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={newPassword}
                onChange={setNewPassword}
              />
              <TextField
                label={t("Confirm new password")}
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={setConfirmPassword}
              />
              <Button type="submit" size="lg" variant="quiet" disabled={pwSubmitting} className="w-full">
                {pwSubmitting ? t("Updating...") : t("Change password")}
              </Button>
            </form>
          )}

          {user.isAdmin && !user.isDev && (
            <div className="space-y-3 pt-5 border-t border-line">
              <h3 className="text-xl leading-tight text-ink">{t("Admin: reset password")}</h3>
              <p className="text-[13px] text-ink-2">
                {t("Set a member's password back to {password} when they forget it.", {
                  password: "123456",
                })}
              </p>
              {resetError && <Notice tone="bad">{ts(resetError)}</Notice>}
              {resetSuccess && (
                <Notice tone="good">
                  {t("Password of {name} was reset to {password}", {
                    name: resetSuccess,
                    password: "123456",
                  })}
                </Notice>
              )}
              <Select
                label={t("Choose the account to reset")}
                value={resetTarget}
                options={PROVISIONED_REPORT_USERNAMES.map((name) => ({ value: name, label: name }))}
                onChange={setResetTarget}
              />
              <Button
                variant="chip"
                size="lg"
                className="w-full"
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
              >
                {resetSubmitting ? t("Resetting...") : t("Reset to {password}", { password: "123456" })}
              </Button>
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}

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
  Calendar,
  Trophy,
  ArrowRight,
  Settings,
  Ticket,
  History,
  ScrollText,
  BarChart3,
} from "lucide-react";
import type {
  ActiveTableSummary,
  AnteType,
  ClubProfile,
  ClubSettlementRecord,
  HandHistoryRecord,
  MonthlyClubLedgerRow,
  MonthlyUserReportRow,
  TableLifecycleStatus,
  UserTableHistoryItem,
} from "../../shared/types.ts";
import { formatCard } from "../../shared/cards.ts";
import { computeMinimalTransfers } from "../../shared/settlement.ts";
import { useAuth } from "../contexts/AuthContext.tsx";
import { apiFetch } from "../lib/api.ts";
import { formatChips, formatNetChips, formatStakesLabel } from "../lib/format.ts";
import { InstallPwaButton } from "../components/InstallPwaButton.tsx";
import { ThemeToggleButton } from "../components/ThemeToggleButton.tsx";

const STAKE_PRESETS = [
  { label: "1/2", sb: 1, bb: 2, min: 40, max: 200 },
  { label: "5/10", sb: 5, bb: 10, min: 200, max: 1000 },
  { label: "10/20", sb: 10, bb: 20, min: 400, max: 2000 },
  { label: "25/50", sb: 25, bb: 50, min: 1000, max: 5000 },
  { label: "50/100", sb: 50, bb: 100, min: 2000, max: 10000 },
];

const TABLE_STATUS_BADGE: Record<
  TableLifecycleStatus,
  { label: string; className: string }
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
  const navigate = useNavigate();

  const [clubs, setClubs] = useState<ClubProfile[]>([]);
  const [selectedClubId, setSelectedClubId] = useState<string | null>(null);
  const [tables, setTables] = useState<ActiveTableSummary[]>([]);
  const [historyTables, setHistoryTables] = useState<UserTableHistoryItem[]>([]);
  const [mainTab, setMainTab] = useState<
    "tables" | "history" | "report" | "ledger" | "sessions"
  >("tables");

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

  // Monthly Ledger state
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [showBB, setShowBB] = useState(false);
  const [ledgerRows, setLedgerRows] = useState<MonthlyClubLedgerRow[]>([]);
  const [settlements, setSettlements] = useState<ClubSettlementRecord[]>([]);
  const [sessions, setSessions] = useState<
    Array<{
      tableId: string;
      tableName: string;
      sessionMonth: string;
      createdAt: string;
      playerCount: number;
      totalBuyIn: number;
    }>
  >([]);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modals
  const [createTableOpen, setCreateTableOpen] = useState(false);
  const [createClubOpen, setCreateClubOpen] = useState(false);
  const [joinClubOpen, setJoinClubOpen] = useState(false);
  const [clubDefaultsOpen, setClubDefaultsOpen] = useState(false);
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

  // Create / Edit Club Form
  const [clubName, setClubName] = useState("");
  const [clubSb, setClubSb] = useState("10");
  const [clubBb, setClubBb] = useState("20");
  const [clubAnte, setClubAnte] = useState("0");
  const [clubAnteType, setClubAnteType] = useState<AnteType>("none");
  const [clubMinBuy, setClubMinBuy] = useState("400");
  const [clubMaxBuy, setClubMaxBuy] = useState("2000");
  const [clubMaxSeats, setClubMaxSeats] = useState("9");
  const [clubTimer, setClubTimer] = useState("30");
  const [clubBank, setClubBank] = useState("60");
  const [inviteCodeInput, setInviteCodeInput] = useState("");

  // Profile Edit Form
  const [profileName, setProfileName] = useState(user?.displayName ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [pwSubmitting, setPwSubmitting] = useState(false);

  // Record Settlement Form
  const [settleFrom, setSettleFrom] = useState("");
  const [settleTo, setSettleTo] = useState("");
  const [settleAmount, setSettleAmount] = useState("");
  const [settleNote, setSettleNote] = useState("");

  const activeClub = clubs.find((c) => c.id === selectedClubId) ?? null;

  const loadClubsAndTables = useCallback(async () => {
    if (!user) return;
    try {
      const [clubsRes, tablesRes, historyRes] = await Promise.all([
        apiFetch<{ clubs: ClubProfile[] }>("/api/clubs", user.token),
        apiFetch<{ tables: ActiveTableSummary[] }>(
          selectedClubId ? `/api/tables?clubId=${encodeURIComponent(selectedClubId)}` : "/api/tables",
          user.token
        ),
        apiFetch<{ tables: UserTableHistoryItem[] }>("/api/history/tables", user.token),
      ]);
      setClubs(clubsRes.clubs);
      setTables(tablesRes.tables);
      setHistoryTables(historyRes.tables);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load lobby");
    }
  }, [user, selectedClubId]);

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
      setHandsError(err instanceof Error ? err.message : "Không tải được lịch sử hand");
    } finally {
      setHandsLoading(false);
    }
  };

  const loadClubLedger = useCallback(async () => {
    if (!user || !selectedClubId) return;
    try {
      const data = await apiFetch<{
        rows: MonthlyClubLedgerRow[];
        settlements: ClubSettlementRecord[];
        sessions: Array<{
          tableId: string;
          tableName: string;
          sessionMonth: string;
          createdAt: string;
          playerCount: number;
          totalBuyIn: number;
        }>;
      }>(
        `/api/clubs/${encodeURIComponent(selectedClubId)}/ledger?month=${encodeURIComponent(
          selectedMonth
        )}`,
        user.token
      );
      setLedgerRows(data.rows);
      setSettlements(data.settlements);
      setSessions(data.sessions);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load ledger");
    }
  }, [user, selectedClubId, selectedMonth]);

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
      setErrorMsg(err instanceof Error ? err.message : "Không tải được báo cáo tháng");
    } finally {
      setReportLoading(false);
    }
  }, [user, reportMonth]);

  useEffect(() => {
    loadClubsAndTables();
  }, [loadClubsAndTables]);

  useEffect(() => {
    loadMonthlyReport();
  }, [loadMonthlyReport]);

  useEffect(() => {
    if (selectedClubId) {
      loadClubLedger();
    } else {
      setLedgerRows([]);
      setSettlements([]);
      setSessions([]);
      if (mainTab !== "tables" && mainTab !== "history" && mainTab !== "report") {
        setMainTab("tables");
      }
    }
  }, [selectedClubId, loadClubLedger, mainTab]);

  if (!user) return null;

  const openCreateTableWithDefaults = () => {
    if (activeClub) {
      setTblName(`${activeClub.name} Table`);
      setTblSb(String(activeClub.defaultSb));
      setTblBb(String(activeClub.defaultBb));
      setTblAnte(String(activeClub.defaultAnte));
      setTblAnteType(activeClub.defaultAnteType);
      setTblMinBuyIn(String(activeClub.defaultMinBuyIn));
      setTblMaxBuyIn(String(activeClub.defaultMaxBuyIn));
      setTblMaxSeats(String(activeClub.defaultMaxSeats));
      setTblTimer(String(activeClub.defaultTurnTimer));
      setTblBank(String(activeClub.defaultTimeBank));
    } else {
      setTblName(`${user.displayName}'s Table`);
    }
    setCreateTableOpen(true);
  };

  const openEditClubDefaults = () => {
    if (!activeClub) return;
    setClubName(activeClub.name);
    setClubSb(String(activeClub.defaultSb));
    setClubBb(String(activeClub.defaultBb));
    setClubAnte(String(activeClub.defaultAnte));
    setClubAnteType(activeClub.defaultAnteType);
    setClubMinBuy(String(activeClub.defaultMinBuyIn));
    setClubMaxBuy(String(activeClub.defaultMaxBuyIn));
    setClubMaxSeats(String(activeClub.defaultMaxSeats));
    setClubTimer(String(activeClub.defaultTurnTimer));
    setClubBank(String(activeClub.defaultTimeBank));
    setClubDefaultsOpen(true);
  };

  const handleCreateTable = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const anteVal = Math.max(0, Number(tblAnte) || 0);
      const res = await apiFetch<{ table: ActiveTableSummary }>("/api/tables", user.token, {
        method: "POST",
        body: JSON.stringify({
          name: tblName,
          clubId: selectedClubId,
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

  const handleCreateClub = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const anteVal = Math.max(0, Number(clubAnte) || 0);
      const res = await apiFetch<{ club: ClubProfile }>("/api/clubs", user.token, {
        method: "POST",
        body: JSON.stringify({
          name: clubName,
          defaultSb: Number(clubSb) || 10,
          defaultBb: Number(clubBb) || 20,
          defaultAnte: anteVal,
          defaultAnteType: anteVal > 0 ? (clubAnteType === "none" ? "classic" : clubAnteType) : "none",
          defaultMinBuyIn: Number(clubMinBuy) || 400,
          defaultMaxBuyIn: Number(clubMaxBuy) || 2000,
          defaultMaxSeats: Number(clubMaxSeats) || 9,
          defaultTurnTimer: Number(clubTimer) || 30,
          defaultTimeBank: Number(clubBank) || 60,
        }),
      });
      setCreateClubOpen(false);
      setClubName("");
      await loadClubsAndTables();
      setSelectedClubId(res.club.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create club");
    }
  };

  const handleUpdateClubDefaults = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeClub) return;
    try {
      const anteVal = Math.max(0, Number(clubAnte) || 0);
      await apiFetch(`/api/clubs/${encodeURIComponent(activeClub.id)}`, user.token, {
        method: "PATCH",
        body: JSON.stringify({
          name: clubName,
          defaultSb: Number(clubSb) || 10,
          defaultBb: Number(clubBb) || 20,
          defaultAnte: anteVal,
          defaultAnteType: anteVal > 0 ? (clubAnteType === "none" ? "classic" : clubAnteType) : "none",
          defaultMinBuyIn: Number(clubMinBuy) || 400,
          defaultMaxBuyIn: Number(clubMaxBuy) || 2000,
          defaultMaxSeats: Number(clubMaxSeats) || 9,
          defaultTurnTimer: Number(clubTimer) || 30,
          defaultTimeBank: Number(clubBank) || 60,
        }),
      });
      setClubDefaultsOpen(false);
      await loadClubsAndTables();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update club defaults");
    }
  };

  const handleJoinClub = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ club: ClubProfile }>("/api/clubs/join", user.token, {
        method: "POST",
        body: JSON.stringify({ inviteCode: inviteCodeInput }),
      });
      setJoinClubOpen(false);
      setInviteCodeInput("");
      await loadClubsAndTables();
      setSelectedClubId(res.club.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Invalid invite code");
    }
  };

  const handleRecordSettlement = async (
    fromUserId: string,
    fromDisplayName: string,
    toUserId: string,
    toDisplayName: string,
    amountChips: number,
    note?: string
  ) => {
    if (!selectedClubId) return;
    try {
      await apiFetch(`/api/clubs/${encodeURIComponent(selectedClubId)}/settlements`, user.token, {
        method: "POST",
        body: JSON.stringify({
          fromUserId,
          fromDisplayName,
          toUserId,
          toDisplayName,
          amountChips,
          note,
        }),
      });
      setSettleAmount("");
      setSettleNote("");
      await loadClubLedger();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to record settlement");
    }
  };

  const clubBB = activeClub?.defaultBb ?? 20;

  // Compute running tab balances (netChips adjusted by recorded settlements when viewing "all", or raw monthly net)
  const adjustedBalances = (() => {
    const map = new Map<string, { userId: string; displayName: string; net: number }>();
    for (const r of ledgerRows) {
      map.set(r.userId, { userId: r.userId, displayName: r.displayName, net: r.netChips });
    }
    if (selectedMonth === "all") {
      for (const s of settlements) {
        const from = map.get(s.fromUserId);
        if (from) from.net += s.amountChips;
        const to = map.get(s.toUserId);
        if (to) to.net -= s.amountChips;
      }
    }
    return Array.from(map.values());
  })();

  const settleTransfers = computeMinimalTransfers(adjustedBalances);
  const totalClubBuyIn = ledgerRows.reduce((s, r) => s + r.totalBuyIn, 0);
  const biggestWinner = [...ledgerRows].sort((a, b) => b.netChips - a.netChips)[0];

  return (
    <div className="min-h-screen bg-[#0b0f14] text-slate-100 flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 min-h-14 sm:min-h-16 pt-[env(safe-area-inset-top)] border-b border-slate-800 bg-[#121821] px-3 sm:px-6 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Spade className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <span className="font-bold text-sm sm:text-base tracking-tight text-white truncate">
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
            title="Sign Out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-3 sm:py-6 grid grid-cols-1 lg:grid-cols-12 content-start items-start gap-3 sm:gap-6">
        {/* Left Sidebar (Desktop) / Compact Horizontal Strip (Mobile) */}
        <aside className="lg:col-span-3 space-y-3 sm:space-y-4">
          <div className="rounded-2xl border border-slate-800 bg-[#121821] p-3 sm:p-4 space-y-2.5 sm:space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Home Game Clubs
              </h2>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setJoinClubOpen(true)}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 cursor-pointer"
                >
                  Join
                </button>
                <button
                  type="button"
                  onClick={() => setCreateClubOpen(true)}
                  className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-white cursor-pointer"
                >
                  + New
                </button>
              </div>
            </div>

            <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible no-scrollbar pb-0.5 lg:pb-0">
              <button
                type="button"
                onClick={() => setSelectedClubId(null)}
                className={`shrink-0 lg:w-full text-left px-3 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  selectedClubId === null
                    ? "bg-emerald-500/15 border border-emerald-500/40 text-emerald-300"
                    : "bg-slate-900/60 lg:bg-transparent hover:bg-slate-800/70 text-slate-300"
                }`}
              >
                All Open Tables
              </button>

              {clubs.map((club) => (
                <button
                  key={club.id}
                  type="button"
                  onClick={() => setSelectedClubId(club.id)}
                  className={`shrink-0 lg:w-full text-left px-3 py-2 rounded-xl transition cursor-pointer ${
                    selectedClubId === club.id
                      ? "bg-emerald-500/15 border border-emerald-500/40 text-emerald-300"
                      : "bg-slate-900/60 lg:bg-transparent hover:bg-slate-800/70 text-slate-300"
                  }`}
                >
                  <div className="text-xs font-semibold truncate">{club.name}</div>
                  <div className="hidden lg:block text-[10px] text-slate-400 font-mono mt-0.5">
                    Default {formatStakesLabel(club.defaultSb, club.defaultBb, club.defaultAnte, club.defaultAnteType)}
                  </div>
                </button>
              ))}
            </div>

            {activeClub && (
              <div className="pt-2.5 sm:pt-3 border-t border-slate-800 flex flex-wrap lg:flex-col items-center lg:items-stretch justify-between gap-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400">Invite:</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(activeClub.inviteCode);
                      setCopiedId("invite-code");
                      setTimeout(() => setCopiedId(null), 1500);
                    }}
                    className="flex items-center gap-1 font-mono font-bold text-amber-300 hover:text-amber-200 cursor-pointer"
                  >
                    <Ticket className="w-3 h-3" />
                    {activeClub.inviteCode}
                    {copiedId === "invite-code" ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>

                {(activeClub.role === "owner" || activeClub.role === "admin") && (
                  <button
                    type="button"
                    onClick={openEditClubDefaults}
                    className="lg:w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Club Defaults</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Main Content */}
        <main className="lg:col-span-9 space-y-5">
          {errorMsg && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-300 flex justify-between items-center">
              <span>{errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg(null)} className="underline cursor-pointer">
                Dismiss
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
                <span className="sm:hidden">Bàn ({tables.length})</span>
                <span className="hidden sm:inline">Active Tables ({tables.length})</span>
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
                <span className="sm:hidden">Lịch sử ({historyTables.length})</span>
                <span className="hidden sm:inline">Lịch sử bàn ({historyTables.length})</span>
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
                <span className="sm:hidden">Báo cáo</span>
                <span className="hidden sm:inline">Báo cáo tháng ({reportRows.length || 13})</span>
              </button>
              {selectedClubId && (
                <>
                  <button
                    type="button"
                    onClick={() => setMainTab("ledger")}
                    className={`shrink-0 px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                      mainTab === "ledger"
                        ? "bg-slate-800 text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Monthly Ledger &amp; Tab
                  </button>
                  <button
                    type="button"
                    onClick={() => setMainTab("sessions")}
                    className={`shrink-0 px-2.5 sm:px-3.5 py-2 rounded-xl text-[11px] sm:text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                      mainTab === "sessions"
                        ? "bg-slate-800 text-white"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    Past Sessions ({sessions.length})
                  </button>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={openCreateTableWithDefaults}
              className="w-full sm:w-auto flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-950/50 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create Table
            </button>
          </div>

          {/* Active Tables Grid */}
          {mainTab === "tables" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {tables.length === 0 ? (
                <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-800 bg-[#121821]/50 p-10 text-center space-y-3">
                  <p className="text-sm text-slate-300 font-medium">No active tables right now</p>
                  <p className="text-xs text-slate-500">
                    Start a new table with your custom SB / BB / Ante and invite your friends!
                  </p>
                  <button
                    type="button"
                    onClick={openCreateTableWithDefaults}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> Create First Table
                  </button>
                </div>
              ) : (
                tables.map((t) => {
                  const badge = TABLE_STATUS_BADGE[t.status] ?? TABLE_STATUS_BADGE.active;
                  return (
                    <div
                      key={t.id}
                      className="rounded-2xl border border-slate-800 bg-[#121821] p-4 flex flex-col justify-between gap-4 hover:border-slate-700 transition"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-bold text-white">{t.name}</h3>
                            <span
                              className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                            {t.hasPassword && <Lock className="w-3.5 h-3.5 text-amber-400" />}
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">Host: {t.hostName}</p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs font-mono font-semibold text-emerald-300 shrink-0">
                          {formatStakesLabel(t.smallBlind, t.bigBlind, t.ante, t.anteType)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                        <span className="flex items-center gap-1.5 text-xs text-slate-400">
                          <Users className="w-3.5 h-3.5" />
                          {t.connectedCount ?? 0} online • {t.seatedCount}/{t.maxSeats} seated
                        </span>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const link = `${window.location.origin}/table/${t.id}`;
                            navigator.clipboard.writeText(link);
                            setCopiedId(t.id);
                            setTimeout(() => setCopiedId(null), 1500);
                          }}
                          className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                          title="Copy invite link"
                        >
                          {copiedId === t.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => navigate(`/table/${t.id}`)}
                          className="flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                        >
                          Join <ArrowRight className="w-3.5 h-3.5" />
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
                    Bạn chưa tham gia bàn nào
                  </p>
                  <p className="text-xs text-slate-500">
                    Khi bạn tạo bàn hoặc ngồi chơi ở một bàn, lịch sử bàn và các hand sẽ hiện tại đây.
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
                              {badge.label}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            Host: {item.hostName} • Hoạt động cuối:{" "}
                            {new Date(item.lastActivityAt).toLocaleString()}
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
                            {formatChips(item.totalBuyIn, item.bigBlind, showBB)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px]">Net</span>
                          <span
                            className={`font-mono font-bold ${
                              item.netChips > 0
                                ? "text-emerald-400"
                                : item.netChips < 0
                                  ? "text-rose-400"
                                  : "text-slate-300"
                            }`}
                          >
                            {formatNetChips(item.netChips, item.bigBlind, showBB)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-500 block text-[10px]">Hands</span>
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
                          Xem các hand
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
                          {item.status === "inactive" ? "Xem bàn (Read-only)" : "Vào bàn"}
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
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#121821] p-4">
                <div className="flex items-center gap-2.5">
                  <Calendar className="w-4 h-4 text-emerald-400" />
                  <select
                    value={reportMonth}
                    onChange={(e) => setReportMonth(e.target.value)}
                    className="rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-1.5 text-base sm:text-xs font-medium text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="all">Toàn thời gian</option>
                    {getRecentMonths().map((m) => (
                      <option key={m} value={m}>
                        Tháng {m}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="text-xs text-slate-400">
                  Thống kê dành riêng cho {reportRows.length || 13} thành viên nội bộ
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
                <div className="rounded-2xl border border-slate-800 bg-[#121821] p-3 sm:p-4">
                  <p className="text-[10px] sm:text-xs text-slate-400">Lượt join bàn</p>
                  <p className="text-base sm:text-xl font-bold font-mono text-white mt-0.5">
                    {reportRows.reduce((s, r) => s + r.tablesJoined, 0)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-[#121821] p-3 sm:p-4">
                  <p className="text-[10px] sm:text-xs text-slate-400">Tổng số hand</p>
                  <p className="text-base sm:text-xl font-bold font-mono text-emerald-400 mt-0.5">
                    {reportRows.reduce((s, r) => s + r.handsPlayed, 0)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-[#121821] p-3 sm:p-4">
                  <p className="text-[10px] sm:text-xs text-slate-400">Top PnL</p>
                  <p className="text-sm sm:text-lg font-bold font-mono text-amber-300 mt-0.5 truncate">
                    {(() => {
                      const top = [...reportRows].sort((a, b) => b.pnl - a.pnl)[0];
                      return top && top.tablesJoined > 0
                        ? `${top.username} (${top.pnl > 0 ? "+" : ""}${top.pnl})`
                        : "—";
                    })()}
                  </p>
                </div>
              </div>

              {reportLoading ? (
                <div className="rounded-2xl border border-slate-800 bg-[#121821] p-8 text-center text-xs text-slate-400">
                  Đang tải báo cáo tháng...
                </div>
              ) : (
                <>
                  {/* Mobile Stacked Cards */}
                  <div className="sm:hidden space-y-2.5">
                    {reportRows.map((r) => (
                      <div
                        key={r.userId}
                        className="rounded-2xl border border-slate-800 bg-[#121821] p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono text-sm font-bold text-white">
                              {r.username}
                            </span>
                            {r.displayName !== r.username && (
                              <span className="ml-1.5 text-xs text-slate-400 truncate">
                                ({r.displayName})
                              </span>
                            )}
                          </div>
                          <span
                            className={`font-mono text-sm font-bold ${
                              r.pnl > 0
                                ? "text-emerald-400"
                                : r.pnl < 0
                                  ? "text-rose-400"
                                  : "text-slate-400"
                            }`}
                          >
                            {r.pnl > 0 ? `+${r.pnl.toLocaleString()}` : r.pnl.toLocaleString()}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-[11px] bg-[#0b0f14] rounded-xl p-2 border border-slate-800/80">
                          <div>
                            <span className="text-slate-500 block">Bàn join</span>
                            <span className="font-mono font-semibold text-slate-200">
                              {r.tablesJoined}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Số hand</span>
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
                    ))}
                  </div>

                  {/* Desktop Table */}
                  <div className="hidden sm:block rounded-2xl border border-slate-800 bg-[#121821] overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-slate-400 border-b border-slate-800 bg-[#0b0f14]/60">
                          <th className="px-4 py-3">Username</th>
                          <th className="px-3 py-3 text-right">Số bàn đã join</th>
                          <th className="px-3 py-3 text-right">Số hand đã chơi</th>
                          <th className="px-3 py-3 text-right">Tổng Buy-In</th>
                          <th className="px-4 py-3 text-right">PnL (Net)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reportRows.map((r) => (
                          <tr
                            key={r.userId}
                            className="border-b border-slate-800/60 hover:bg-slate-800/25"
                          >
                            <td className="px-4 py-3">
                              <span className="font-mono font-bold text-white">{r.username}</span>
                              {r.displayName !== r.username && (
                                <span className="ml-2 text-slate-400">({r.displayName})</span>
                              )}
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
                            <td
                              className={`px-4 py-3 text-right font-mono font-bold ${
                                r.pnl > 0
                                  ? "text-emerald-400"
                                  : r.pnl < 0
                                    ? "text-rose-400"
                                    : "text-slate-400"
                              }`}
                            >
                              {r.pnl > 0 ? `+${r.pnl.toLocaleString()}` : r.pnl.toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Monthly & All-Time Ledger Tab */}
          {mainTab === "ledger" && activeClub && (
            <div className="space-y-5">
              {/* Filter Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-[#121821] p-4">
                <div className="flex items-center gap-2.5">
                  <Calendar className="w-4 h-4 text-emerald-400" />
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-1.5 text-xs font-medium text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="all">All Time</option>
                    {getRecentMonths().map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setShowBB((v) => !v)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                    showBB
                      ? "bg-amber-500/20 border-amber-500/50 text-amber-300"
                      : "bg-slate-800 border-slate-700 text-slate-300"
                  }`}
                >
                  View: {showBB ? `Big Blinds (${clubBB})` : "Integer Chips"}
                </button>
              </div>

              {/* KPI Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-2xl border border-slate-800 bg-[#121821] p-4">
                  <p className="text-xs text-slate-400">Sessions in Period</p>
                  <p className="text-xl font-bold text-white mt-1">
                    {sessions.filter((s) => selectedMonth === "all" || s.sessionMonth === selectedMonth).length}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-[#121821] p-4">
                  <p className="text-xs text-slate-400">Total Buy-Ins</p>
                  <p className="text-xl font-bold font-mono text-white mt-1">
                    {formatChips(totalClubBuyIn, clubBB, showBB)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-800 bg-[#121821] p-4">
                  <p className="text-xs text-slate-400 flex items-center gap-1">
                    <Trophy className="w-3.5 h-3.5 text-amber-400" /> Top Player
                  </p>
                  <p className="text-xl font-bold text-emerald-400 mt-1 truncate">
                    {biggestWinner
                      ? `${biggestWinner.displayName} (${formatNetChips(
                          biggestWinner.netChips,
                          clubBB,
                          showBB
                        )})`
                      : "—"}
                  </p>
                </div>
              </div>

              {/* Leaderboard Table */}
              <div className="rounded-2xl border border-slate-800 bg-[#121821] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 bg-[#0e141c]">
                        <th className="px-4 py-3 text-left">Player</th>
                        <th className="px-3 py-3 text-right">Tables</th>
                        <th className="px-3 py-3 text-right">Buy-In</th>
                        <th className="px-3 py-3 text-right">Buy-Out</th>
                        <th className="px-3 py-3 text-right">Net (+/-)</th>
                        <th className="px-3 py-3 text-right">Hands</th>
                        <th className="px-3 py-3 text-right">VPIP / PFR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                            No hands or buy-ins recorded for this period yet.
                          </td>
                        </tr>
                      ) : (
                        [...ledgerRows]
                          .sort((a, b) => b.netChips - a.netChips)
                          .map((r) => (
                            <tr key={r.userId} className="border-b border-slate-800/60 hover:bg-slate-800/20">
                              <td className="px-4 py-3 font-semibold text-white">{r.displayName}</td>
                              <td className="px-3 py-3 text-right font-mono text-slate-300">
                                {r.tablesJoined}
                              </td>
                              <td className="px-3 py-3 text-right font-mono text-slate-300">
                                {formatChips(r.totalBuyIn, clubBB, showBB)}
                              </td>
                              <td className="px-3 py-3 text-right font-mono text-slate-300">
                                {formatChips(r.totalBuyOut, clubBB, showBB)}
                              </td>
                              <td
                                className={`px-3 py-3 text-right font-mono font-bold ${
                                  r.netChips > 0
                                    ? "text-emerald-400"
                                    : r.netChips < 0
                                      ? "text-rose-400"
                                      : "text-slate-400"
                                }`}
                              >
                                {formatNetChips(r.netChips, clubBB, showBB)}
                              </td>
                              <td className="px-3 py-3 text-right font-mono text-slate-300">
                                {r.handsPlayed}
                              </td>
                              <td className="px-3 py-3 text-right font-mono text-slate-400">
                                {r.handsPlayed ? Math.round((r.vpipHands / r.handsPlayed) * 100) : 0}% /{" "}
                                {r.handsPlayed ? Math.round((r.pfrHands / r.handsPlayed) * 100) : 0}%
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Running Tab Settle Up & Payments */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-2xl border border-slate-800 bg-[#121821] p-4 space-y-3">
                  <h3 className="text-sm font-bold text-white">
                    Suggested Settle-Up ({selectedMonth === "all" ? "Running Tab" : selectedMonth})
                  </h3>
                  {settleTransfers.length === 0 ? (
                    <p className="text-xs text-slate-500">Everyone is settled up!</p>
                  ) : (
                    <div className="space-y-2">
                      {settleTransfers.map((t, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-xl bg-[#0b0f14] border border-slate-800 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="text-rose-300 font-semibold">{t.fromDisplayName}</span>{" "}
                            <span className="text-slate-500">owes</span>{" "}
                            <span className="text-emerald-300 font-semibold">{t.toDisplayName}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-amber-300">
                              {formatChips(t.amount, clubBB, showBB)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleRecordSettlement(
                                  t.fromUserId,
                                  t.fromDisplayName,
                                  t.toUserId,
                                  t.toDisplayName,
                                  t.amount,
                                  `Settled ${selectedMonth}`
                                )
                              }
                              className="px-2 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 cursor-pointer"
                            >
                              Mark Paid
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-800 bg-[#121821] p-4 space-y-3">
                  <h3 className="text-sm font-bold text-white">Payment History &amp; Manual Entry</h3>
                  {ledgerRows.length >= 2 && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const fromPlayer = ledgerRows.find((r) => r.userId === settleFrom);
                        const toPlayer = ledgerRows.find((r) => r.userId === settleTo);
                        if (!fromPlayer || !toPlayer || fromPlayer.userId === toPlayer.userId) return;
                        handleRecordSettlement(
                          fromPlayer.userId,
                          fromPlayer.displayName,
                          toPlayer.userId,
                          toPlayer.displayName,
                          Math.max(1, Number(settleAmount) || 0),
                          settleNote || undefined
                        );
                      }}
                      className="grid grid-cols-2 gap-2"
                    >
                      <select
                        value={settleFrom}
                        onChange={(e) => setSettleFrom(e.target.value)}
                        className="rounded-lg bg-[#0b0f14] border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-white"
                        required
                      >
                        <option value="">From...</option>
                        {ledgerRows.map((r) => (
                          <option key={r.userId} value={r.userId}>
                            {r.displayName}
                          </option>
                        ))}
                      </select>
                      <select
                        value={settleTo}
                        onChange={(e) => setSettleTo(e.target.value)}
                        className="rounded-lg bg-[#0b0f14] border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-white"
                        required
                      >
                        <option value="">To...</option>
                        {ledgerRows.map((r) => (
                          <option key={r.userId} value={r.userId}>
                            {r.displayName}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        required
                        placeholder="Chips"
                        value={settleAmount}
                        onChange={(e) => setSettleAmount(e.target.value)}
                        className="rounded-lg bg-[#0b0f14] border border-slate-700 px-2 py-1.5 text-base sm:text-xs text-white"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
                      >
                        Record Payment
                      </button>
                    </form>
                  )}

                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {settlements.length === 0 ? (
                      <p className="text-xs text-slate-500">No payments recorded yet.</p>
                    ) : (
                      settlements.map((s) => (
                        <div
                          key={s.id}
                          className="text-xs flex items-center justify-between text-slate-300 border-b border-slate-800/60 pb-1.5"
                        >
                          <span>
                            {s.fromDisplayName} paid {s.toDisplayName}
                          </span>
                          <span className="font-mono font-semibold text-emerald-400">
                            {formatChips(s.amountChips, clubBB, showBB)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Past Sessions Tab */}
          {mainTab === "sessions" && activeClub && (
            <div className="rounded-2xl border border-slate-800 bg-[#121821] divide-y divide-slate-800">
              {sessions.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No club sessions recorded yet.
                </div>
              ) : (
                sessions.map((s) => (
                  <div key={s.tableId} className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">{s.tableName}</p>
                      <p className="text-xs text-slate-400">
                        {s.sessionMonth} • {s.playerCount} players • Total Buy-in:{" "}
                        {formatChips(s.totalBuyIn, clubBB, showBB)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/table/${s.tableId}`)}
                      className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                    >
                      Open Table
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </main>
      </div>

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
              <h3 className="text-base font-bold text-white">Create Poker Table</h3>
              <button
                type="button"
                onClick={() => setCreateTableOpen(false)}
                className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Table Name</label>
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
              <label className="block text-xs text-slate-400 mb-1.5">Quick Presets (SB/BB)</label>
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
                <label className="block text-xs text-slate-300 mb-1">Ante (0 = none)</label>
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
              <label className="block text-xs text-slate-300 mb-1">Ante Mode</label>
              <select
                value={Number(tblAnte) > 0 && tblAnteType === "none" ? "classic" : tblAnteType}
                onChange={(e) => setTblAnteType(e.target.value as AnteType)}
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2.5 text-base sm:text-sm text-white"
              >
                <option value="none">No Ante</option>
                <option value="classic">Classic Ante (each player posts)</option>
                <option value="bb_ante">Big Blind Ante (BB posts once)</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Min Buy-In</label>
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
                <label className="block text-xs text-slate-300 mb-1">Max Buy-In</label>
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
                <label className="block text-xs text-slate-300 mb-1">Seats (2–10)</label>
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
                <label className="block text-xs text-slate-300 mb-1">Turn Timer (s)</label>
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
                <label className="block text-xs text-slate-300 mb-1">Time Bank (s)</label>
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
                Table Password (optional)
              </label>
              <input
                type="password"
                value={tblPassword}
                onChange={(e) => setTblPassword(e.target.value)}
                placeholder="Leave blank for open link"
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
              Enable Rabbit Hunting
            </label>

            <button
              type="submit"
              className="w-full min-h-[46px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white text-sm font-bold cursor-pointer"
            >
              Launch Table
            </button>
          </form>
        </div>
      )}

      {/* Create / Edit Club Defaults Modal */}
      {(createClubOpen || clubDefaultsOpen) && (
        <div
          onClick={() => {
            setCreateClubOpen(false);
            setClubDefaultsOpen(false);
          }}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={createClubOpen ? handleCreateClub : handleUpdateClubDefaults}
            className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#121821] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                {createClubOpen ? "Create Home Game Club" : "Club Default Table Settings"}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCreateClubOpen(false);
                  setClubDefaultsOpen(false);
                }}
                className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Club Name</label>
              <input
                type="text"
                required
                value={clubName}
                onChange={(e) => setClubName(e.target.value)}
                placeholder="e.g. Friday Night Crew"
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2 text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Default SB</label>
                <input
                  type="number"
                  min={1}
                  value={clubSb}
                  onChange={(e) => setClubSb(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-2.5 py-2 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Default BB</label>
                <input
                  type="number"
                  min={1}
                  value={clubBb}
                  onChange={(e) => setClubBb(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-2.5 py-2 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Default Ante</label>
                <input
                  type="number"
                  min={0}
                  value={clubAnte}
                  onChange={(e) => setClubAnte(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-2.5 py-2 text-xs text-white font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Default Ante Mode</label>
              <select
                value={Number(clubAnte) > 0 && clubAnteType === "none" ? "classic" : clubAnteType}
                onChange={(e) => setClubAnteType(e.target.value as AnteType)}
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2 text-xs text-white"
              >
                <option value="none">No Ante</option>
                <option value="classic">Classic Ante</option>
                <option value="bb_ante">Big Blind Ante</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Min Buy-In</label>
                <input
                  type="number"
                  min={1}
                  value={clubMinBuy}
                  onChange={(e) => setClubMinBuy(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-2.5 py-2 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Max Buy-In</label>
                <input
                  type="number"
                  min={1}
                  value={clubMaxBuy}
                  onChange={(e) => setClubMaxBuy(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-2.5 py-2 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Seats</label>
                <input
                  type="number"
                  min={2}
                  max={10}
                  value={clubMaxSeats}
                  onChange={(e) => setClubMaxSeats(e.target.value)}
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-2.5 py-2 text-xs text-white font-mono"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold cursor-pointer"
            >
              {createClubOpen ? "Create Club" : "Save Defaults"}
            </button>
          </form>
        </div>
      )}

      {/* Join Club Modal */}
      {joinClubOpen && (
        <div
          onClick={() => setJoinClubOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleJoinClub}
            className="w-full max-w-sm rounded-2xl border border-slate-800 bg-[#121821] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Join Club</h3>
              <button
                type="button"
                onClick={() => setJoinClubOpen(false)}
                className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Club Invite Code</label>
              <input
                type="text"
                required
                value={inviteCodeInput}
                onChange={(e) => setInviteCodeInput(e.target.value)}
                placeholder="e.g. A7K9P2"
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3 py-2 text-base sm:text-sm text-white uppercase font-mono"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold cursor-pointer"
            >
              Join Club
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
                  Lịch sử Hand — {handsModalTable.tableName}
                </h3>
                <p className="text-xs text-slate-400">
                  {formatStakesLabel(
                    handsModalTable.smallBlind,
                    handsModalTable.bigBlind,
                    handsModalTable.ante,
                    handsModalTable.anteType
                  )}{" "}
                  • {handsList.length} hand gần nhất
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
                  Đang tải lịch sử hand...
                </div>
              ) : handsError ? (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-300">
                  {handsError}
                </div>
              ) : handsList.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  Bàn này chưa có hand nào được chia.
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

                    <p className="text-slate-200 font-medium">{hand.summary}</p>

                    {hand.actions.length > 0 && (
                      <details className="text-[11px] text-slate-400">
                        <summary className="cursor-pointer hover:text-slate-200 select-none">
                          Chi tiết {hand.actions.length} hành động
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
              <h3 className="text-base font-bold text-white">Hồ sơ & Bảo mật</h3>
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
                <label className="block text-xs text-slate-300 mb-1">Tên hiển thị</label>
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
                Lưu tên hiển thị
              </button>
            </form>

            {!user.isDev && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setPwError(null);
                  setPwSuccess(null);
                  if (newPassword.length < 6) {
                    setPwError("Mật khẩu mới phải có ít nhất 6 ký tự");
                    return;
                  }
                  if (newPassword !== confirmPassword) {
                    setPwError("Xác nhận mật khẩu mới không khớp");
                    return;
                  }
                  setPwSubmitting(true);
                  try {
                    await changePassword(currentPassword, newPassword);
                    setCurrentPassword("");
                    setNewPassword("");
                    setConfirmPassword("");
                    setPwSuccess("Đổi mật khẩu thành công!");
                  } catch (err) {
                    setPwError(err instanceof Error ? err.message : "Đổi mật khẩu thất bại");
                  } finally {
                    setPwSubmitting(false);
                  }
                }}
                className="space-y-3 pt-4 border-t border-slate-800"
              >
                <h4 className="text-sm font-semibold text-white">Đổi mật khẩu</h4>
                {pwError && (
                  <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-300">
                    {pwError}
                  </div>
                )}
                {pwSuccess && (
                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-300">
                    {pwSuccess}
                  </div>
                )}
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Mật khẩu hiện tại</label>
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
                    Mật khẩu mới (tối thiểu 6 ký tự)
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
                  <label className="block text-xs text-slate-300 mb-1">Xác nhận mật khẩu mới</label>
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
                  {pwSubmitting ? "Đang cập nhật..." : "Đổi mật khẩu"}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

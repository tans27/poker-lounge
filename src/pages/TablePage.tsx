import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Copy,
  Layers,
  Menu,
  MessageSquare,
  Pause,
  Play,
  PlusCircle,
  Receipt,
  ScrollText,
  UserMinus,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type {
  ActionType,
  ChatMessage,
  ClientMessage,
  EditableTableSettings,
  EmojiReaction,
  HandHistoryRecord,
  PublicTableState,
  ServerMessage,
  ShowOption,
} from "../../shared/types.ts";
import { useAuth } from "../contexts/AuthContext.tsx";
import { apiFetch } from "../lib/api.ts";
import { formatStakesLabel } from "../lib/format.ts";
import { soundManager } from "../lib/sounds.ts";
import { useShowdownReveal, type ShowdownRevealSession } from "../lib/useShowdownReveal.ts";
import { PokerTable } from "../components/PokerTable.tsx";
import { ThemeToggleButton } from "../components/ThemeToggleButton.tsx";
import { ActionBar, type PreAction } from "../components/ActionBar.tsx";
import { TableDrawer, type DrawerTab } from "../components/TableDrawer.tsx";

export function TablePage() {
  const { tableId } = useParams<{ tableId: string }>();
  const { user } = useAuth();
  const [table, setTable] = useState<PublicTableState | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [handHistories, setHandHistories] = useState<HandHistoryRecord[]>([]);
  const [reactions, setReactions] = useState<EmojiReaction[]>([]);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  const [showBB, setShowBB] = useState(false);
  const [fourColorDeck, setFourColorDeck] = useState(false);
  const [muted, setMuted] = useState(() => soundManager.isMuted());
  const [copiedLink, setCopiedLink] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("chat");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [preAction, setPreAction] = useState<PreAction>("none");
  const [revealSession, setRevealSession] = useState<ShowdownRevealSession | null>(null);

  // Seat / Rebuy modals
  const [seatModalIdx, setSeatModalIdx] = useState<number | null>(null);
  const [buyInAmount, setBuyInAmount] = useState("1000");
  const [tablePassword, setTablePassword] = useState("");
  const [rebuyModalOpen, setRebuyModalOpen] = useState(false);
  const [rebuyAmount, setRebuyAmount] = useState("500");

  const wsRef = useRef<WebSocket | null>(null);
  const prevStateRef = useRef<PublicTableState | null>(null);
  const lowTimerWarnedKeyRef = useRef<string | null>(null);

  const sendMessage = useCallback((msg: ClientMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  // Unlock Web Audio on first user interaction for mobile/iOS browsers
  useEffect(() => {
    const handleUnlock = () => {
      soundManager.unlock();
    };
    window.addEventListener("pointerdown", handleUnlock, { once: true });
    window.addEventListener("keydown", handleUnlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", handleUnlock);
      window.removeEventListener("keydown", handleUnlock);
    };
  }, []);

  // Play low-timer warning beep when viewer's turn crosses <= 5s remaining
  useEffect(() => {
    if (!table || !user || table.paused) return;
    const viewer = table.seats.find((s) => s?.userId === user.userId);
    if (!viewer || table.actingSeat !== viewer.seatIndex || table.turnDeadline === null) {
      return;
    }
    const turnKey = `${table.handNumber}-${table.street}-${table.actingSeat}-${table.turnDeadline}`;
    if (lowTimerWarnedKeyRef.current === turnKey) return;

    const msUntilWarning = table.turnDeadline - Date.now() - 5000;
    if (msUntilWarning <= 0) {
      lowTimerWarnedKeyRef.current = turnKey;
      soundManager.play("timerWarning");
      return;
    }
    const timer = window.setTimeout(() => {
      if (lowTimerWarnedKeyRef.current !== turnKey) {
        lowTimerWarnedKeyRef.current = turnKey;
        soundManager.play("timerWarning");
      }
    }, msUntilWarning);

    return () => window.clearTimeout(timer);
  }, [table, user]);

  // Fetch initial hand histories
  useEffect(() => {
    if (!tableId || !user) return;
    apiFetch<{ hands: HandHistoryRecord[] }>(`/api/tables/${tableId}/hands`, user.token)
      .then((res) => setHandHistories(res.hands))
      .catch(() => {});
  }, [tableId, user]);

  // Connect WebSocket
  useEffect(() => {
    if (!tableId || !user) return;
    let closedByUser = false;
    let reconnectTimer: number | undefined;

    function connect() {
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${proto}//${window.location.host}/api/tables/${tableId}/ws?token=${encodeURIComponent(
        user!.token
      )}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data as string) as ServerMessage;
        if (msg.type === "state") {
          const prev = prevStateRef.current;
          const next = msg.state;

          // Sound cues
          if (prev) {
            if (
              next.handNumber > prev.handNumber ||
              (next.board.length > prev.board.length && next.showdownRevealMs === 0)
            ) {
              soundManager.play("deal");
            }
            if (
              prev.street !== "showdown" &&
              next.street === "showdown" &&
              prev.handNumber === next.handNumber &&
              next.showdownRevealMs > 0
            ) {
              setRevealSession({
                handNumber: next.handNumber,
                startedAt: Date.now(),
                baseBoard: prev.board.length,
              });
            }
            const viewerSeat = next.seats.find((s) => s?.userId === user!.userId);
            if (
              viewerSeat &&
              next.actingSeat === viewerSeat.seatIndex &&
              prev.actingSeat !== viewerSeat.seatIndex
            ) {
              soundManager.play("yourTurn");
            }
            if (next.usingTimeBank && !prev.usingTimeBank) {
              soundManager.play("timerWarning");
            }
          }

          prevStateRef.current = next;
          setTable(next);
        } else if (msg.type === "chat_history") {
          setChatMessages(msg.messages);
        } else if (msg.type === "chat") {
          setChatMessages((prev) => [...prev.slice(-99), msg.message]);
        } else if (msg.type === "emoji_reaction") {
          soundManager.play("reaction");
          setReactions((prev) => [...prev.slice(-15), msg.reaction]);
          window.setTimeout(() => {
            setReactions((prev) => prev.filter((r) => r.id !== msg.reaction.id));
          }, 2600);
        } else if (msg.type === "hand_history") {
          setHandHistories((prev) => [msg.hand, ...prev.slice(0, 99)]);
        } else if (msg.type === "error") {
          setErrorToast(msg.message);
          window.setTimeout(() => setErrorToast(null), 4000);
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (!closedByUser) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    }

    connect();
    return () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [tableId, user]);

  const { displayTable } = useShowdownReveal(table, revealSession, user?.userId ?? "");

  // Sound cues driven by what is actually displayed (so reveals feel in sync)
  const displayedCardCountRef = useRef(0);
  const displayedWinnersRef = useRef(0);
  useEffect(() => {
    if (!displayTable) return;
    const shown =
      displayTable.board.length +
      displayTable.seats.reduce(
        (sum, seat) => sum + (seat?.visibleCards?.filter(Boolean).length ?? 0),
        0
      );
    if (shown > displayedCardCountRef.current && displayTable.street === "showdown") {
      soundManager.play("deal");
    }
    displayedCardCountRef.current = shown;

    const winnerCount = displayTable.winners.length;
    if (winnerCount > 0 && displayedWinnersRef.current === 0) {
      soundManager.play("win");
    }
    displayedWinnersRef.current = winnerCount;
  }, [displayTable]);

  if (!user) return null;

  const viewerSeat = table?.seats.find((s) => s?.userId === user.userId) ?? null;
  const isHost = table?.hostId === user.userId;

  const handleCopyInvite = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundManager.setMuted(next);
  };

  const handleSeatSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (seatModalIdx === null) return;
    sendMessage({
      type: "request_seat",
      seatIndex: seatModalIdx,
      amount: Math.floor(Number(buyInAmount) || table?.config.minBuyIn || 400),
      password: tablePassword || undefined,
    });
    setSeatModalIdx(null);
    setTablePassword("");
  };

  const handleRebuySubmit = (e: FormEvent) => {
    e.preventDefault();
    sendMessage({
      type: "request_rebuy",
      amount: Math.floor(Number(rebuyAmount) || 0),
    });
    setRebuyModalOpen(false);
  };

  const handleAction = useCallback(
    (action: ActionType, amount?: number) => {
      if (action === "check") soundManager.play("check");
      else if (action === "fold") soundManager.play("fold");
      else soundManager.play("chip");
      sendMessage({ type: "player_action", action, amount });
    },
    [sendMessage]
  );

  if (!table) {
    return (
      <div className="min-h-screen bg-[#0b0f14] flex items-center justify-center text-slate-300 text-sm">
        Connecting to table {tableId}...
      </div>
    );
  }

  const isInactive = table.tableStatus === "inactive";
  const handInProgress = table.street !== "idle" && table.street !== "showdown";
  const viewerInActiveHand =
    viewerSeat !== null &&
    (viewerSeat.status === "active" ||
      viewerSeat.status === "all_in" ||
      viewerSeat.status === "folded");
  const canRebuy =
    !isInactive &&
    viewerSeat !== null &&
    viewerSeat.stack === 0 &&
    !(handInProgress && viewerInActiveHand);
  const defaultRebuyAmount = Math.min(
    table.config.maxBuyIn,
    Math.max(table.config.minBuyIn, table.config.bigBlind * 50)
  );

  return (
    <div className="h-[100dvh] bg-[#0b0f14] flex flex-col overflow-hidden overscroll-none-table">
      {/* Top Bar */}
      <header className="shrink-0 min-h-12 sm:min-h-14 pt-[env(safe-area-inset-top)] border-b border-slate-800 bg-[#121821] px-2 sm:px-5 py-1 flex items-center justify-between gap-1.5 sm:gap-2">
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <Link
            to="/"
            className="p-1.5 sm:p-2 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-300 transition shrink-0"
            title="Back to Lobby"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <h1 className="text-xs sm:text-base font-bold text-white truncate">
                {table.config.name}
              </h1>
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  connected ? "bg-emerald-400" : "bg-rose-500"
                }`}
                title={connected ? "Connected" : "Reconnecting"}
              />
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 text-[10px] sm:text-[11px] text-slate-400">
              <span className="font-mono text-emerald-400 font-semibold truncate">
                {formatStakesLabel(
                  table.config.smallBlind,
                  table.config.bigBlind,
                  table.config.ante,
                  table.config.anteType
                )}
              </span>
              {table.handNumber > 0 && <span className="hidden xs:inline">• #{table.handNumber}</span>}
              {table.spectatorCount > 0 && (
                <span className="sm:hidden text-slate-400">• 👁 {table.spectatorCount}</span>
              )}
              {table.pendingConfig && (
                <span className="hidden sm:inline text-amber-300">• Stakes changing next hand</span>
              )}
            </div>
          </div>
        </div>

        {/* Utility Controls */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {!isInactive && isHost && !table.gameStarted && (
            <button
              type="button"
              disabled={
                table.seats.filter((s) => s !== null && !s.sittingOut && s.stack > 0).length < 2
              }
              onClick={() => sendMessage({ type: "host_start_hand" })}
              title="Start the game (requires at least 2 seated players)"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] sm:text-xs font-bold text-white cursor-pointer transition"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start</span>
            </button>
          )}

          {!isInactive && isHost && table.gameStarted && (
            <button
              type="button"
              onClick={() => sendMessage({ type: "host_pause", paused: !table.paused })}
              className={`flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold border transition cursor-pointer ${
                table.paused
                  ? "bg-emerald-600 hover:bg-emerald-500 border-emerald-500 text-white"
                  : "bg-amber-600/20 hover:bg-amber-600/30 border-amber-500/40 text-amber-300"
              }`}
              title={table.paused ? "Resume game" : "Pause game"}
            >
              {table.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{table.paused ? "Resume" : "Pause"}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowBB((v) => !v)}
            className={`px-2 sm:px-2.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold border transition cursor-pointer ${
              showBB
                ? "bg-amber-500/20 border-amber-500/50 text-amber-300"
                : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
            }`}
            title="Toggle Chips / Big Blinds display"
          >
            {showBB ? "BB" : "Chips"}
          </button>

          <button
            type="button"
            onClick={() => setFourColorDeck((v) => !v)}
            className={`hidden md:flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
              fourColorDeck
                ? "bg-sky-500/20 border-sky-500/50 text-sky-300"
                : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
            }`}
            title="Toggle 4-color deck"
          >
            <Layers className="w-3.5 h-3.5" />
            4C
          </button>

          <ThemeToggleButton className="hidden md:flex" />

          <button
            type="button"
            onClick={handleToggleMute}
            className="hidden md:flex p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            title={muted ? "Unmute sounds" : "Mute sounds"}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleCopyInvite}
            className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            title="Copy invite link"
          >
            {copiedLink ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">{copiedLink ? "Copied" : "Invite"}</span>
          </button>

          {!isInactive && viewerSeat && (
            <div className="hidden md:flex items-center gap-2">
              {canRebuy && (
                <button
                  type="button"
                  onClick={() => {
                    setRebuyAmount(String(defaultRebuyAmount));
                    setRebuyModalOpen(true);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-semibold text-emerald-300 cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>Rebuy</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => sendMessage({ type: "toggle_sit_out" })}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                  viewerSeat.sittingOut
                    ? "bg-amber-500/20 border-amber-500/50 text-amber-300"
                    : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {viewerSeat.sittingOut ? "I'm Back" : "Sit Out"}
              </button>
              <button
                type="button"
                onClick={() => sendMessage({ type: "stand_up" })}
                className="p-2 rounded-lg bg-slate-800 hover:bg-rose-950/60 text-slate-300 hover:text-rose-300 cursor-pointer"
                title="Stand up"
              >
                <UserMinus className="w-4 h-4" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="lg:hidden relative p-1.5 sm:p-2 rounded-lg bg-slate-800 text-slate-200 cursor-pointer"
            title="Open Table Menu"
          >
            <Menu className="w-4 h-4" />
            {isInactive && (
            <div className="max-w-2xl mx-auto w-full rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-1.5 text-center text-[11px] sm:text-xs text-amber-200 shrink-0">
              Bàn này đã ngừng hoạt động (quá 24h không có thao tác) — chỉ có thể xem lại lịch sử.
            </div>
          )}

          {!isInactive && isHost && table.pendingRequests.length > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold flex items-center justify-center">
                {table.pendingRequests.length}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Table + Action Bar */}
        <main className="flex-1 flex flex-col justify-between px-1.5 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] sm:p-4 overflow-hidden">
          {errorToast && (
            <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-rose-950 border border-rose-500/60 px-4 py-2 text-xs font-medium text-rose-200 shadow-xl">
              {errorToast}
            </div>
          )}

          {isInactive && (
            <div className="max-w-2xl mx-auto w-full rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-1.5 text-center text-[11px] sm:text-xs text-amber-200 shrink-0">
              Bàn này đã ngừng hoạt động (quá 24h không có thao tác) — chỉ có thể xem lại lịch sử.
            </div>
          )}

          {!isInactive && isHost && table.pendingRequests.length > 0 && (
            <div className="max-w-xl mx-auto w-full rounded-xl bg-amber-500/15 border border-amber-500/40 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] sm:text-xs text-amber-200 shrink-0">
              <span className="truncate">
                {table.pendingRequests.length} pending seat/rebuy request(s)
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => sendMessage({ type: "approve_all_requests" })}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                >
                  Approve All
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerTab("host");
                    setMobileDrawerOpen(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-semibold cursor-pointer"
                >
                  Review
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 flex items-center justify-center">
            <PokerTable
              table={displayTable ?? table}
              currentUserId={user.userId}
              showBB={showBB}
              fourColorDeck={fourColorDeck}
              reactions={reactions}
              onClickEmptySeat={(idx) => {
                if (isInactive) return;
                setSeatModalIdx(idx);
                setBuyInAmount(
                  String(Math.min(table.config.maxBuyIn, table.config.bigBlind * 50))
                );
              }}
              onRabbitHunt={() => sendMessage({ type: "rabbit_hunt" })}
              onStartGame={() => sendMessage({ type: "host_start_hand" })}
              onTogglePause={(paused) => sendMessage({ type: "host_pause", paused })}
            />
          </div>

          <div className="shrink-0 pt-1 space-y-1.5">
            {/* Compact Mobile Utility Strip (hidden during active turn to maximize table height) */}
            {table.legalActions === null && (
            <div className="md:hidden flex items-center gap-1.5 overflow-x-auto no-scrollbar px-0.5">
              <button
                type="button"
                onClick={() => {
                  setDrawerTab("chat");
                  setMobileDrawerOpen(true);
                }}
                className="shrink-0 min-h-[30px] flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-700/80 text-[11px] text-slate-200 active:scale-95 transition"
              >
                <MessageSquare className="w-3 h-3 text-emerald-400" />
                Chat
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerTab("log");
                  setMobileDrawerOpen(true);
                }}
                className="shrink-0 min-h-[30px] flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-700/80 text-[11px] text-slate-200 active:scale-95 transition"
              >
                <ScrollText className="w-3 h-3 text-sky-400" />
                Log
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerTab("ledger");
                  setMobileDrawerOpen(true);
                }}
                className="shrink-0 min-h-[30px] flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-700/80 text-[11px] text-slate-200 active:scale-95 transition"
              >
                <Receipt className="w-3 h-3 text-amber-400" />
                Ledger
              </button>
              {!isInactive && viewerSeat && canRebuy && (
                <button
                  type="button"
                  onClick={() => {
                    setRebuyAmount(String(defaultRebuyAmount));
                    setRebuyModalOpen(true);
                  }}
                  className="shrink-0 min-h-[30px] flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-600/20 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 active:scale-95 transition"
                >
                  <PlusCircle className="w-3 h-3" />
                  Rebuy
                </button>
              )}
              {!isInactive && viewerSeat && (
                <>
                  <button
                    type="button"
                    onClick={() => sendMessage({ type: "toggle_sit_out" })}
                    className={`shrink-0 min-h-[30px] px-2.5 py-0.5 rounded-full border text-[11px] font-medium active:scale-95 transition ${
                      viewerSeat.sittingOut
                        ? "bg-amber-500/20 border-amber-500/50 text-amber-300"
                        : "bg-slate-900 border-slate-700/80 text-slate-300"
                    }`}
                  >
                    {viewerSeat.sittingOut ? "I'm Back" : "Sit Out"}
                  </button>
                  <button
                    type="button"
                    onClick={() => sendMessage({ type: "stand_up" })}
                    className="shrink-0 min-h-[30px] flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-700/80 text-[11px] text-rose-300 active:scale-95 transition"
                  >
                    <UserMinus className="w-3 h-3" />
                    Stand
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setFourColorDeck((v) => !v)}
                className={`shrink-0 min-h-[30px] flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-semibold active:scale-95 transition ${
                  fourColorDeck
                    ? "bg-sky-500/20 border-sky-500/50 text-sky-300"
                    : "bg-slate-900 border-slate-700/80 text-slate-300"
                }`}
              >
                <Layers className="w-3 h-3" />
                4C
              </button>
              <button
                type="button"
                onClick={handleToggleMute}
                className="shrink-0 min-h-[30px] flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-700/80 text-[11px] text-slate-300 active:scale-95 transition"
              >
                {muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                {muted ? "Muted" : "Sound"}
              </button>
              <ThemeToggleButton compact />
            </div>
            )}

            {isInactive ? (
              <div className="w-full max-w-3xl mx-auto rounded-2xl border border-amber-500/30 bg-[#121821]/95 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                <span>Chế độ chỉ xem lịch sử — không thể đặt cược hoặc ngồi vào bàn.</span>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerTab("log");
                    setMobileDrawerOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 font-semibold cursor-pointer"
                >
                  Xem lịch sử ván &amp; Ledger
                </button>
              </div>
            ) : (
              <ActionBar
                table={table}
                currentUserId={user.userId}
                showBB={showBB}
                preAction={preAction}
                onChangePreAction={setPreAction}
                onAction={handleAction}
                onSetShowOption={(option: ShowOption) =>
                  sendMessage({ type: "set_show_option", option })
                }
              />
            )}
          </div>
        </main>

        {/* Desktop Side Drawer */}
        <aside className="hidden lg:block w-88 shrink-0 h-full">
          <TableDrawer
            table={table}
            currentUserId={user.userId}
            showBB={showBB}
            chatMessages={chatMessages}
            handHistories={handHistories}
            activeTab={drawerTab}
            onChangeTab={setDrawerTab}
            onSendChat={(text) => sendMessage({ type: "chat", text })}
            onSendReaction={(emoji) => sendMessage({ type: "emoji_reaction", emoji })}
            onApproveRequest={(requestId) =>
              sendMessage({ type: "approve_request", requestId })
            }
            onApproveAllRequests={() => sendMessage({ type: "approve_all_requests" })}
            onRejectRequest={(requestId) =>
              sendMessage({ type: "reject_request", requestId })
            }
            onPauseToggle={(paused) => sendMessage({ type: "host_pause", paused })}
            onStartHand={() => sendMessage({ type: "host_start_hand" })}
            onEditStack={(seatIndex, stack) =>
              sendMessage({ type: "host_edit_stack", seatIndex, stack })
            }
            onStandUpSeat={(seatIndex) =>
              sendMessage({ type: "host_stand_up_seat", seatIndex })
            }
            onKickSeat={(seatIndex) => sendMessage({ type: "host_kick_seat", seatIndex })}
            onTransferHost={(targetUserId) =>
              sendMessage({ type: "host_transfer_host", targetUserId })
            }
            onUpdateSettings={(settings: EditableTableSettings) =>
              sendMessage({ type: "host_update_settings", settings })
            }
          />
        </aside>

        {/* Mobile Slide-Over Drawer */}
        {mobileDrawerOpen && (
          <div
            onClick={() => setMobileDrawerOpen(false)}
            className="lg:hidden fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm h-full flex flex-col bg-[#121821]"
            >
              <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
                <span className="text-xs font-semibold text-slate-300">Table Panel</span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 min-h-0">
                <TableDrawer
                  table={table}
                  currentUserId={user.userId}
                  showBB={showBB}
                  chatMessages={chatMessages}
                  handHistories={handHistories}
                  activeTab={drawerTab}
                  onChangeTab={setDrawerTab}
                  onSendChat={(text) => sendMessage({ type: "chat", text })}
                  onSendReaction={(emoji) => sendMessage({ type: "emoji_reaction", emoji })}
                  onApproveRequest={(requestId) =>
                    sendMessage({ type: "approve_request", requestId })
                  }
                  onApproveAllRequests={() => sendMessage({ type: "approve_all_requests" })}
                  onRejectRequest={(requestId) =>
                    sendMessage({ type: "reject_request", requestId })
                  }
                  onPauseToggle={(paused) => sendMessage({ type: "host_pause", paused })}
                  onStartHand={() => sendMessage({ type: "host_start_hand" })}
                  onEditStack={(seatIndex, stack) =>
                    sendMessage({ type: "host_edit_stack", seatIndex, stack })
                  }
                  onStandUpSeat={(seatIndex) =>
                    sendMessage({ type: "host_stand_up_seat", seatIndex })
                  }
                  onKickSeat={(seatIndex) => sendMessage({ type: "host_kick_seat", seatIndex })}
                  onTransferHost={(targetUserId) =>
                    sendMessage({ type: "host_transfer_host", targetUserId })
                  }
                  onUpdateSettings={(settings: EditableTableSettings) =>
                    sendMessage({ type: "host_update_settings", settings })
                  }
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Seat Buy-In Modal */}
      {seatModalIdx !== null && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleSeatSubmit}
            className="w-full max-w-sm rounded-2xl border border-slate-800 bg-[#121821] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                Request Seat #{seatModalIdx + 1}
              </h3>
              <button
                type="button"
                onClick={() => setSeatModalIdx(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">
                Buy-In Stack ({table.config.minBuyIn} – {table.config.maxBuyIn} chips)
              </label>
              <div className="flex gap-2 mb-2">
                {[
                  { label: "Min", val: table.config.minBuyIn },
                  {
                    label: "50 BB",
                    val: Math.min(
                      table.config.maxBuyIn,
                      Math.max(table.config.minBuyIn, table.config.bigBlind * 50)
                    ),
                  },
                  { label: "Max", val: table.config.maxBuyIn },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setBuyInAmount(String(preset.val))}
                    className="flex-1 min-h-[36px] rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-xs font-semibold text-emerald-300 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <input
                type="number"
                inputMode="numeric"
                required
                min={table.config.minBuyIn}
                max={table.config.maxBuyIn}
                value={buyInAmount}
                onChange={(e) => setBuyInAmount(e.target.value)}
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
              />
            </div>

            {table.config.hasPassword && !isHost && (
              <div>
                <label className="block text-xs text-slate-300 mb-1">Table Password</label>
                <input
                  type="password"
                  required
                  value={tablePassword}
                  onChange={(e) => setTablePassword(e.target.value)}
                  placeholder="Enter table password"
                  className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}

            <button
              type="submit"
              className="w-full min-h-[46px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white text-sm font-semibold cursor-pointer"
            >
              {isHost ? "Sit Down" : "Send Seat Request"}
            </button>
          </form>
        </div>
      )}

      {/* Rebuy Modal */}
      {rebuyModalOpen && canRebuy && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleRebuySubmit}
            className="w-full max-w-sm rounded-2xl border border-slate-800 bg-[#121821] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">Rebuy</h3>
              <button
                type="button"
                onClick={() => setRebuyModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1.5">
                Rebuy Amount ({table.config.minBuyIn} – {table.config.maxBuyIn})
              </label>
              <div className="flex gap-2 mb-2">
                {[
                  { label: "Min", val: table.config.minBuyIn },
                  {
                    label: "50 BB",
                    val: Math.min(
                      table.config.maxBuyIn,
                      Math.max(table.config.minBuyIn, table.config.bigBlind * 50)
                    ),
                  },
                  { label: "Max", val: table.config.maxBuyIn },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setRebuyAmount(String(preset.val))}
                    className="flex-1 min-h-[36px] rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-xs font-semibold text-emerald-300 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <input
                type="number"
                inputMode="numeric"
                required
                min={table.config.minBuyIn}
                max={table.config.maxBuyIn}
                value={rebuyAmount}
                onChange={(e) => setRebuyAmount(e.target.value)}
                className="w-full rounded-xl bg-[#0b0f14] border border-slate-700 px-3.5 py-2.5 text-base sm:text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[46px] py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white text-sm font-semibold cursor-pointer"
            >
              {isHost ? "Add Chips" : "Request Rebuy"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  CircleStop,
  Copy,
  DoorOpen,
  LogOut,
  MessageSquare,
  Pause,
  Play,
  PlusCircle,
  ScrollText,
  UserMinus,
  X,
} from "lucide-react";
import type {
  ActionType,
  Card,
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
import { chatBubbleMs } from "../lib/chatBubble.ts";
import { formatStakesLabel } from "../lib/format.ts";
import { soundManager } from "../lib/sounds.ts";
import { useShowdownReveal, type ShowdownRevealSession } from "../lib/useShowdownReveal.ts";
import { useSnapshotQueue } from "../lib/useSnapshotQueue.ts";
import { BuyInField } from "../components/BuyInField.tsx";
import { Button, IconButton } from "../components/ui/Button.tsx";
import { Dialog } from "../components/ui/Dialog.tsx";
import { TextField } from "../components/ui/Field.tsx";
import { NightSummaryDialog } from "../components/NightSummaryDialog.tsx";
import { RequestsButton } from "../components/RequestsButton.tsx";
import { QuickReactions } from "../components/QuickReactions.tsx";
import { TableMenu, TopButton } from "../components/TableMenu.tsx";
import { PokerTable } from "../components/PokerTable.tsx";
import { HandReplay } from "../components/HandReplay.tsx";
import { ActionBar } from "../components/ActionBar.tsx";
import type { PreAction } from "../lib/preAction.ts";
import { usePersistedFlag } from "../lib/usePersistedFlag.ts";
import { useConfirmTap } from "../lib/useConfirmTap.ts";
import { ConfirmButton } from "../components/ConfirmButton.tsx";
import { useWakeLock } from "../lib/useWakeLock.ts";
import { SettingsMenu } from "../components/DisplaySettings.tsx";
import { TableDrawer, type DrawerTab } from "../components/TableDrawer.tsx";
import { useLang } from "../contexts/LanguageContext.tsx";

/** From here on the panel with the chat is always beside the table (Tailwind's `lg`). */
const panelAlwaysOpen = () => window.matchMedia("(min-width: 64rem)").matches;
/** Shortest time between two reactions. */
const REACTION_GAP_MS = 800;
const TOOL_BUTTON =
  "relative w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-well hover:bg-well-2 text-ink flex items-center justify-center cursor-pointer active:scale-95 transition";

export function TablePage() {
  const { tableId } = useParams<{ tableId: string }>();
  const { user } = useAuth();
  const { t, ts } = useLang();
  const [table, setTable] = useState<PublicTableState | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatBubbles, setChatBubbles] = useState<ChatMessage[]>([]);
  const [handHistories, setHandHistories] = useState<HandHistoryRecord[]>([]);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [reactions, setReactions] = useState<EmojiReaction[]>([]);
  const lastReactionAt = useRef(0);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  const [showBB, toggleBB] = usePersistedFlag("show_bb");
  const [fourColorDeck, toggleFourColor] = usePersistedFlag("four_color");
  const [hideCompanions, toggleCompanions] = usePersistedFlag("hide_companions");
  const [hideChatBubbles, toggleChatBubbles] = usePersistedFlag("hide_chat_bubbles");
  const [muted, setMuted] = useState(() => soundManager.isMuted());
  const [copiedLink, setCopiedLink] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("chat");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [preAction, setPreAction] = useState<PreAction | null>(null);
  const [revealSession, setRevealSession] = useState<ShowdownRevealSession | null>(null);
  const [unreadChat, setUnreadChat] = useState(0);
  const [replayHand, setReplayHand] = useState<HandHistoryRecord | null>(null);
  const [myCards, setMyCards] = useState<{ handNumber: number; cards: Card[] } | null>(null);
  const drawerViewRef = useRef({ open: false, tab: "chat" as DrawerTab });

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

  // Sitting out or coming back is kept until the server confirms it. Phones drop the
  // connection while locked, which is just when players get sat out.
  const wantedSitOutRef = useRef<boolean | null>(null);
  const sitOutTimerRef = useRef<number | undefined>(undefined);
  const reconnectRef = useRef<() => void>(() => {});

  const clearWantedSitOut = useCallback(() => {
    wantedSitOutRef.current = null;
    window.clearTimeout(sitOutTimerRef.current);
  }, []);

  const setSitOut = useCallback(
    (sittingOut: boolean) => {
      wantedSitOutRef.current = sittingOut;
      window.clearTimeout(sitOutTimerRef.current);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        sendMessage({ type: "toggle_sit_out", sittingOut });
        // No answer: the connection only looks open. A new one sends it again.
        sitOutTimerRef.current = window.setTimeout(() => reconnectRef.current(), 3000);
      } else {
        reconnectRef.current();
      }
    },
    [sendMessage]
  );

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
    const turnKey = `${table.handNumber}-${table.street}-${table.actingSeat}-${table.currentBet}-${table.usingTimeBank}`;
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

  // Applies one server snapshot
  const applySnapshot = useCallback(
    (incoming: PublicTableState, prev: PublicTableState | null, receivedAt: number) => {
      if (!user) return;
      // Deadlines use the server clock: convert them to this device's clock
      const skewMs = incoming.serverNow !== undefined ? receivedAt - incoming.serverNow : 0;
      const toLocal = (t: number | null) => (t !== null ? t + skewMs : null);
      const next: PublicTableState = {
        ...incoming,
        turnDeadline: toLocal(incoming.turnDeadline),
        showWindowDeadline: toLocal(incoming.showWindowDeadline),
      };

      // Remember the viewer's own hole cards locally (survives folding)
      const mine = next.seats.find((s) => s?.userId === user.userId);
      const c0 = mine?.visibleCards?.[0];
      const c1 = mine?.visibleCards?.[1];
      if (mine && c0 && c1 && mine.status !== "folded") {
        setMyCards({ handNumber: next.handNumber, cards: [c0, c1] });
      } else {
        setMyCards((old) => (old && old.handNumber === next.handNumber ? old : null));
      }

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
        const viewerSeat = next.seats.find((s) => s?.userId === user.userId);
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
    },
    [user]
  );
  const snapshotQueue = useSnapshotQueue(applySnapshot);
  const pushSnapshot = snapshotQueue.push;
  const resetSnapshots = snapshotQueue.reset;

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
      window.clearTimeout(reconnectTimer);
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${proto}//${window.location.host}/api/tables/${tableId}/ws?token=${encodeURIComponent(
        user!.token
      )}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        resetSnapshots();
        setConnected(true);
        const sittingOut = wantedSitOutRef.current;
        if (sittingOut !== null) {
          ws.send(JSON.stringify({ type: "toggle_sit_out", sittingOut } satisfies ClientMessage));
        }
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data as string) as ServerMessage;
        if (msg.type === "state") {
          const seat = msg.state.seats.find((s) => s?.userId === user!.userId);
          if (!seat || seat.sittingOut === wantedSitOutRef.current) clearWantedSitOut();
          pushSnapshot(msg.state);
        } else if (msg.type === "chat_history") {
          setChatMessages(msg.messages);
        } else if (msg.type === "chat") {
          setChatMessages((prev) => [...prev.slice(-99), msg.message]);
          const view = drawerViewRef.current;
          if (msg.message.userId !== user!.userId) {
            if (!((view.open || panelAlwaysOpen()) && view.tab === "chat")) {
              setUnreadChat((n) => n + 1);
            }
            // One per player: a newer message takes the place of the last one
            setChatBubbles((prev) => [
              ...prev.filter((m) => m.userId !== msg.message.userId),
              msg.message,
            ]);
            window.setTimeout(() => {
              setChatBubbles((prev) => prev.filter((m) => m.id !== msg.message.id));
            }, chatBubbleMs(msg.message.text));
          }
        } else if (msg.type === "emoji_reaction") {
          soundManager.play("reaction");
          setReactions((prev) => [...prev.slice(-15), msg.reaction]);
          window.setTimeout(() => {
            setReactions((prev) => prev.filter((r) => r.id !== msg.reaction.id));
          }, 2600);
        } else if (msg.type === "hand_history") {
          setHandHistories((prev) => [msg.hand, ...prev.slice(0, 99)]);
        } else if (msg.type === "error") {
          clearWantedSitOut();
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

    function reconnectNow() {
      const old = wsRef.current;
      if (old?.readyState === WebSocket.CONNECTING) return;
      if (old) {
        old.onmessage = null;
        old.onclose = null;
        old.close();
      }
      setConnected(false);
      connect();
    }
    reconnectRef.current = reconnectNow;

    // Browsers slow timers down in the background: do not wait for the retry
    function onVisible() {
      if (!document.hidden && wsRef.current?.readyState !== WebSocket.OPEN) reconnectNow();
    }
    document.addEventListener("visibilitychange", onVisible);

    connect();
    return () => {
      closedByUser = true;
      reconnectRef.current = () => {};
      document.removeEventListener("visibilitychange", onVisible);
      clearWantedSitOut();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [tableId, user, pushSnapshot, resetSnapshots, clearWantedSitOut]);

  const { displayTable, revealing } = useShowdownReveal(table, revealSession, user?.userId ?? "");
  const myHoleCards =
    myCards && table && myCards.handNumber === table.handNumber ? myCards.cards : null;

  // Track whether chat is visible so unread badges clear correctly
  useEffect(() => {
    drawerViewRef.current = { open: mobileDrawerOpen, tab: drawerTab };
    if ((mobileDrawerOpen || panelAlwaysOpen()) && drawerTab === "chat") setUnreadChat(0);
  }, [mobileDrawerOpen, drawerTab]);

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

  const handleAction = useCallback(
    (action: ActionType, amount?: number) => {
      if (action === "check") soundManager.play("check");
      else if (action === "fold") soundManager.play("fold");
      else soundManager.play("chip");
      sendMessage({ type: "player_action", action, amount });
    },
    [sendMessage]
  );

  // The tab title calls players back from another tab
  const isMyTurn = table !== null && table.legalActions !== null && !table.paused;
  useEffect(() => {
    if (!isMyTurn) return;
    const original = document.title;
    document.title = `🟢 ${t("Your turn!")} — PokerLounge`;
    return () => {
      document.title = original;
    };
  }, [isMyTurn, t]);

  const standUpTap = useConfirmTap(() => sendMessage({ type: "stand_up" }));
  const isSeated = Boolean(user && table?.seats.some((s) => s?.userId === user.userId));
  useWakeLock(isSeated && table?.tableStatus !== "inactive");

  if (!user) return null;

  const viewerSeat = table?.seats.find((s) => s?.userId === user.userId) ?? null;
  const isHost = table?.hostId === user.userId;
  const toggleSitOut = () => {
    if (viewerSeat) setSitOut(!viewerSeat.sittingOut);
  };
  // Without chips only a rebuy brings a player back
  const canToggleSitOut = viewerSeat !== null && !(viewerSeat.sittingOut && viewerSeat.stack === 0);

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

  const openDrawerTab = (tab: DrawerTab) => {
    setDrawerTab(tab);
    setMobileDrawerOpen(true);
    if (tab === "chat") setUnreadChat(0);
  };

  if (!table) {
    return (
      <div className="min-h-dvh bg-ground felt-ground flex items-center justify-center text-ink-2 text-sm">
        {t("Connecting to table {id}...", { id: tableId ?? "" })}
      </div>
    );
  }

  // Someone watching has no seat to show a message at
  const watcherMessage = chatBubbles.filter(
    (m) => !(displayTable ?? table).seats.some((s) => s?.userId === m.userId)
  ).at(-1);

  // The finished hand is saved before its showdown has been played out on screen
  const visibleHistories = revealing
    ? handHistories.filter((h) => h.handNumber !== table.handNumber)
    : handHistories;
  // A table that ends with a showdown still plays that showdown out first
  const isInactive = table.tableStatus === "inactive" && !revealing;
  const pauseOn = table.paused || Boolean(table.pauseAfterHand);
  const togglePause = () => sendMessage({ type: "host_pause", paused: !pauseOn });
  const endTable = (ended: boolean) => sendMessage({ type: "host_end_table", ended });
  const sendReaction = (emoji: string, targetSeatIndex?: number) => {
    if (Date.now() - lastReactionAt.current < REACTION_GAP_MS) return;
    lastReactionAt.current = Date.now();
    sendMessage({ type: "emoji_reaction", emoji, targetSeatIndex });
  };
  const openSummary = () => {
    setMobileDrawerOpen(false);
    setSummaryOpen(true);
  };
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
    !revealing &&
    !(handInProgress && viewerInActiveHand);
  const defaultRebuyAmount = Math.min(
    table.config.maxBuyIn,
    Math.max(table.config.minBuyIn, table.config.bigBlind * 50)
  );
  const openRebuy = () => {
    setRebuyAmount(String(defaultRebuyAmount));
    setRebuyModalOpen(true);
  };

  return (
    <div className="h-[100dvh] bg-ground felt-ground flex flex-col overflow-hidden overscroll-none-table pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      {/* Top Bar */}
      <header className="shrink-0 min-h-12 sm:min-h-14 short:min-h-11 pt-[env(safe-area-inset-top)] px-2 sm:px-5 py-1 flex items-center justify-between gap-1.5 sm:gap-2">
        <div className="flex items-center gap-1 lg:gap-2.5 min-w-0">
          <div className="lg:hidden flex shrink-0">
            <TableMenu
              hostPendingCount={table.pendingRequests.length}
              isHost={isHost}
              connected={connected}
              canRebuy={canRebuy}
              showBB={showBB}
              fourColorDeck={fourColorDeck}
              muted={muted}
              copiedLink={copiedLink}
              onOpenTab={openDrawerTab}
              onOpenSummary={openSummary}
              onRebuy={openRebuy}
              onToggleBB={toggleBB}
              onToggleFourColor={toggleFourColor}
              onToggleMute={handleToggleMute}
              hideCompanions={hideCompanions}
              onToggleCompanions={toggleCompanions}
              hideChatBubbles={hideChatBubbles}
              onToggleChatBubbles={toggleChatBubbles}
              onCopyInvite={handleCopyInvite}
            />
            {!isInactive && viewerSeat && (
              <>
                <TopButton
                  icon={<LogOut className={`w-5 h-5 ${standUpTap.asking ? "text-warn" : ""}`} />}
                  label={standUpTap.asking ? t("Sure?") : t("Leave")}
                  title={t("Stand Up")}
                  onClick={standUpTap.press}
                />
                {canToggleSitOut && (
                  <TopButton
                    icon={<DoorOpen className={`w-5 h-5 ${viewerSeat.sittingOut ? "text-warn" : ""}`} />}
                    label={viewerSeat.sittingOut ? t("Return") : t("Away")}
                    title={viewerSeat.sittingOut ? t("I'm Back") : t("Sit Out")}
                    onClick={toggleSitOut}
                  />
                )}
              </>
            )}
          </div>
          <Link
            to="/"
            className="hidden lg:flex w-10 h-10 items-center justify-center rounded-full bg-well hover:bg-well-2 text-ink-2 transition shrink-0"
            title={t("Back to Lobby")}
            aria-label={t("Back to Lobby")}
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          {/* Upright phones show this on the felt */}
          <div className="min-w-0 hidden sm:block short:block">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <h1 className="text-lg sm:text-xl font-normal leading-tight text-ink truncate">
                {table.config.name}
              </h1>
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  connected ? "bg-good" : "bg-danger"
                }`}
                title={connected ? t("Connected") : t("Reconnecting")}
              />
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] text-ink-2">
              <span className="font-mono text-good font-semibold truncate">
                {formatStakesLabel(
                  table.config.smallBlind,
                  table.config.bigBlind,
                  table.config.ante,
                  table.config.anteType
                )}
              </span>
              {table.handNumber > 0 && <span className="inline">• #{table.handNumber}</span>}
              {table.spectatorCount > 0 && (
                <span className="lg:hidden text-ink-2">• 👁 {table.spectatorCount}</span>
              )}
              {table.pendingConfig && (
                <span className="hidden sm:inline text-warn">• {t("Stakes changing next hand")}</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
          {!isInactive && isHost && (
            <RequestsButton
              requests={table.pendingRequests}
              config={table.config}
              quiet={table.legalActions !== null}
              onApprove={(requestId, amount) =>
                sendMessage({ type: "approve_request", requestId, amount })
              }
              onApproveAll={() => sendMessage({ type: "approve_all_requests" })}
              onReject={(requestId) => sendMessage({ type: "reject_request", requestId })}
            />
          )}
          {!isInactive && isHost && (
            <div className="lg:hidden flex gap-1.5">
              {table.gameStarted && !table.endAfterHand && (
                <button
                  type="button"
                  onClick={togglePause}
                  aria-pressed={pauseOn}
                  aria-label={table.paused ? t("Resume") : pauseOn ? t("Cancel pause") : t("Pause")}
                  className={`w-10 h-10 rounded-lg border flex items-center justify-center cursor-pointer ${
                    pauseOn ? "bg-key border-transparent text-on-key" : "bg-well border-line text-ink"
                  }`}
                >
                  {pauseOn ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
                </button>
              )}
              {table.endAfterHand ? (
                <button
                  type="button"
                  onClick={() => endTable(false)}
                  className="h-10 px-3 rounded-lg bg-key text-on-key text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  {t("Keep playing")}
                </button>
              ) : (
                <ConfirmButton
                  onConfirm={() => endTable(true)}
                  title={t("End table")}
                  className="w-10 h-10 rounded-lg border border-line bg-well text-ink flex items-center justify-center cursor-pointer"
                >
                  <CircleStop className="w-5 h-5" />
                </ConfirmButton>
              )}
            </div>
          )}
          {/* Utility Controls: desktop only. Phones and tablets have the buttons above and the menu. */}
          <div className="hidden lg:flex items-center gap-2 shrink-0">
            {!isInactive && isHost && table.gameStarted && !table.endAfterHand && (
              <button
                type="button"
                onClick={togglePause}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                  pauseOn
                    ? "bg-key hover:bg-key-2 border-good/35 text-on-key"
                    : "bg-warn/12 hover:bg-warn/12 border-warn/35 text-warn"
                }`}
                title={
                  table.paused
                    ? t("Resume game")
                    : pauseOn
                      ? t("Pausing after this hand")
                      : t("Pause game")
                }
              >
                {pauseOn ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>
                  {table.paused ? t("Resume") : pauseOn ? t("Cancel pause") : t("Pause")}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyInvite}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-well hover:bg-well-2 text-xs font-medium text-ink cursor-pointer"
              title={t("Copy invite link")}
            >
              {copiedLink ? (
                <Check className="w-3.5 h-3.5 text-good" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedLink ? t("Copied") : t("Invite")}</span>
            </button>

            {!isInactive && viewerSeat && (
              <div className="flex items-center gap-2">
                {canRebuy && (
                  <button
                    type="button"
                    onClick={openRebuy}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-good/15 hover:bg-good/25 border border-good/35 text-xs font-semibold text-good cursor-pointer"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>{t("Rebuy")}</span>
                  </button>
                )}
                {canToggleSitOut && (
                  <button
                    type="button"
                    onClick={toggleSitOut}
                    className={`px-2.5 py-1.5 rounded-full text-xs font-medium border cursor-pointer ${
                      viewerSeat.sittingOut
                        ? "bg-warn/12 border-warn/35 text-warn"
                        : "bg-well border-line text-ink-2 hover:bg-well-2"
                    }`}
                  >
                    {viewerSeat.sittingOut ? t("I'm Back") : t("Sit Out")}
                  </button>
                )}
                <ConfirmButton
                  onConfirm={() => sendMessage({ type: "stand_up" })}
                  className="inline-flex items-center justify-center p-2 rounded-full bg-well hover:bg-bad/15 text-ink-2 hover:text-bad cursor-pointer"
                  title={t("Stand Up")}
                >
                  <UserMinus className="w-4 h-4" />
                </ConfirmButton>
              </div>
            )}

            <SettingsMenu
              showBB={showBB}
              fourColorDeck={fourColorDeck}
              muted={muted}
              onToggleBB={toggleBB}
              onToggleFourColor={toggleFourColor}
              onToggleMute={handleToggleMute}
              hideCompanions={hideCompanions}
              onToggleCompanions={toggleCompanions}
              hideChatBubbles={hideChatBubbles}
              onToggleChatBubbles={toggleChatBubbles}
            />
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Table + Action Bar */}
        <main className="flex-1 flex flex-col justify-between px-1.5 pt-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] sm:p-4 short:flex-row short:gap-2 short:px-2 short:pt-1 short:pb-[max(0.35rem,env(safe-area-inset-bottom))] overflow-hidden">
          {errorToast && (
            <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-bad/15 border border-bad/35 px-4 py-2 text-xs font-medium text-bad">
              {ts(errorToast)}
            </div>
          )}

          {watcherMessage && !hideChatBubbles && !errorToast && (
            <div
              key={watcherMessage.id}
              // Over the top bar, whose buttons still work: lower down it would cover the top seats
              className="fixed top-[max(0.5rem,env(safe-area-inset-top))] inset-x-0 z-40 flex justify-center px-4 pointer-events-none"
            >
              <p
                style={{ "--chat-ms": `${chatBubbleMs(watcherMessage.text)}ms` } as CSSProperties}
                className="max-w-xs rounded-xl bg-white text-[#17181c] px-3 py-1.5 text-xs line-clamp-2 [overflow-wrap:anywhere] animate-chat-bubble"
              >
                <span className="font-bold">{watcherMessage.displayName}: </span>
                {watcherMessage.text}
              </p>
            </div>
          )}

          <div className="flex-1 min-h-0 min-w-0 flex items-center justify-center">
            <PokerTable
              table={displayTable ?? table}
              currentUserId={user.userId}
              showBB={showBB}
              fourColorDeck={fourColorDeck}
              reactions={reactions}
              chatBubbles={hideChatBubbles ? [] : chatBubbles}
              hideCompanions={hideCompanions}
              onReactTo={viewerSeat && !isInactive ? (seat, emoji) => sendReaction(emoji, seat) : undefined}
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
              onInvite={handleCopyInvite}
              inviteCopied={copiedLink}
              myHoleCards={myHoleCards}
            />
          </div>

          <div className="shrink-0 pt-1 lg:pt-2 short:w-[236px] short:pt-0 flex flex-col justify-end">
            {isInactive ? (
              <div className="w-full h-[120px] short:h-auto max-w-2xl mx-auto rounded-[22px] paper p-2 flex flex-wrap content-center items-center justify-center gap-2 text-xs text-ink-2 text-center">
                <p className="w-full">
                  {table.endedByHost
                    ? t("The host ended this table. You can still view its history.")
                    : t("This table closed after 24 hours without activity. You can still view its history.")}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerTab("log");
                    setMobileDrawerOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-full bg-well hover:bg-well-2 text-good font-semibold cursor-pointer"
                >
                  {t("View hands & ledger")}
                </button>
                <button
                  type="button"
                  onClick={openSummary}
                  className="px-3 py-1.5 rounded-full bg-key hover:bg-key-2 text-on-key font-semibold cursor-pointer"
                >
                  {t("Night summary")}
                </button>
              </div>
            ) : (
              <ActionBar
                tools={
                  <>
                    <button
                      type="button"
                      onClick={() => openDrawerTab("chat")}
                      aria-label={unreadChat > 0 ? t("Chat, {n} unread", { n: unreadChat }) : t("Chat")}
                      className={TOOL_BUTTON}
                    >
                      <MessageSquare className="w-5 h-5" />
                      {unreadChat > 0 && (
                        <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-chip text-chip-ink text-[10px] font-bold flex items-center justify-center">
                          {unreadChat > 9 ? "9+" : unreadChat}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openDrawerTab("log")}
                      aria-label={t("Log")}
                      title={t("Log")}
                      className={TOOL_BUTTON}
                    >
                      <ScrollText className="w-5 h-5" />
                    </button>
                    {viewerSeat && <QuickReactions onSend={sendReaction} />}
                  </>
                }
                table={displayTable ?? table}
                currentUserId={user.userId}
                showBB={showBB}
                preAction={preAction}
                onChangePreAction={setPreAction}
                onAction={handleAction}
                onSetShowOption={(option: ShowOption) =>
                  sendMessage({ type: "set_show_option", option })
                }
                myHoleCards={myHoleCards}
                onShowCards={(cardIndexes) => sendMessage({ type: "show_cards", cardIndexes })}
                onSitBackIn={() => setSitOut(false)}
                onRebuy={canRebuy ? openRebuy : undefined}
              />
            )}

          </div>
        </main>

        {/* Desktop Side Drawer */}
        <aside className="hidden lg:block w-88 shrink-0 h-full">
          <TableDrawer
            table={displayTable ?? table}
            currentUserId={user.userId}
            showBB={showBB}
            chatMessages={chatMessages}
            unreadChat={unreadChat}
            handHistories={visibleHistories}
            onReplayHand={setReplayHand}
            activeTab={drawerTab}
            onChangeTab={setDrawerTab}
            onSendChat={(text) => sendMessage({ type: "chat", text })}
            onSendReaction={sendReaction}
            onOpenSummary={openSummary}
            onApproveRequest={(requestId) =>
              sendMessage({ type: "approve_request", requestId })
            }
            onApproveAllRequests={() => sendMessage({ type: "approve_all_requests" })}
            onRejectRequest={(requestId) =>
              sendMessage({ type: "reject_request", requestId })
            }
            onPauseToggle={(paused) => sendMessage({ type: "host_pause", paused })}
            onEndTable={endTable}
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
            className="lg:hidden fixed inset-0 z-50 flex justify-end bg-[#061d15]/75 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm h-full flex flex-col paper"
            >
              <div className="flex items-center justify-between px-3 py-2 border-b border-line">
                <span className="pl-2 font-display text-xl leading-tight text-ink">{t("Table Panel")}</span>
                <IconButton label={t("Close panel")} onClick={() => setMobileDrawerOpen(false)}>
                  <X className="w-5 h-5" />
                </IconButton>
              </div>
              <div className="flex-1 min-h-0">
                <TableDrawer
                  table={displayTable ?? table}
                  currentUserId={user.userId}
                  showBB={showBB}
                  chatMessages={chatMessages}
                  unreadChat={unreadChat}
                  handHistories={visibleHistories}
                  onReplayHand={setReplayHand}
                  activeTab={drawerTab}
                  onChangeTab={setDrawerTab}
                  onSendChat={(text) => sendMessage({ type: "chat", text })}
                  onSendReaction={sendReaction}
                  onOpenSummary={openSummary}
                  onApproveRequest={(requestId) =>
                    sendMessage({ type: "approve_request", requestId })
                  }
                  onApproveAllRequests={() => sendMessage({ type: "approve_all_requests" })}
                  onRejectRequest={(requestId) =>
                    sendMessage({ type: "reject_request", requestId })
                  }
                  onPauseToggle={(paused) => sendMessage({ type: "host_pause", paused })}
                  onEndTable={endTable}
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

      {replayHand && (
        <HandReplay
          key={replayHand.handNumber}
          hand={replayHand}
          hands={visibleHistories}
          onChangeHand={setReplayHand}
          currentUserId={user.userId}
          showBB={showBB}
          fourColorDeck={fourColorDeck}
          isViewerTurn={table.legalActions !== null}
          onClose={() => setReplayHand(null)}
        />
      )}

      {seatModalIdx !== null && (
        <Dialog
          title={t("Request Seat #{n}", { n: seatModalIdx + 1 })}
          onClose={() => setSeatModalIdx(null)}
          onSubmit={handleSeatSubmit}
          footer={
            <Button type="submit" size="lg" className="w-full">
              {isHost ? t("Sit Down") : t("Send Seat Request")}
            </Button>
          }
        >
          <BuyInField config={table.config} value={buyInAmount} onChange={setBuyInAmount} />
          {table.config.hasPassword && !isHost && (
            <TextField
              label={t("Table Password")}
              type="password"
              autoComplete="off"
              required
              value={tablePassword}
              onChange={setTablePassword}
            />
          )}
        </Dialog>
      )}

      {rebuyModalOpen && canRebuy && (
        <Dialog
          title={t("Rebuy")}
          onClose={() => setRebuyModalOpen(false)}
          onSubmit={handleRebuySubmit}
          footer={
            <Button type="submit" size="lg" className="w-full">
              {isHost ? t("Add Chips") : t("Request Rebuy")}
            </Button>
          }
        >
          <BuyInField config={table.config} value={rebuyAmount} onChange={setRebuyAmount} />
        </Dialog>
      )}

      {summaryOpen && (
        <NightSummaryDialog
          table={displayTable ?? table}
          histories={visibleHistories}
          showBB={showBB}
          onClose={() => setSummaryOpen(false)}
        />
      )}
    </div>
  );
}

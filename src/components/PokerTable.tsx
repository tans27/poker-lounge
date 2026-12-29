import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Rabbit, Eye, Play, Pause } from "lucide-react";
import type {
  Card,
  EmojiReaction,
  PublicSeatState,
  PublicTableState,
} from "../../shared/types.ts";
import { evaluateLiveHand, type LiveHandStrength } from "../../shared/evaluator.ts";
import { formatChips } from "../lib/format.ts";
import { cardKey, getWinningCards } from "../lib/winningCards.ts";
import {
  CARD_WIDTHS,
  computeTableLayout,
  type SeatAnchor,
  type TableLayout,
} from "../lib/tableLayout.ts";
import { computeEquity, formatEquity, getAllInHands, getReplayHands } from "../lib/equity.ts";
import { Portrait } from "./Cover.tsx";
import { PlayingCard } from "./PlayingCard.tsx";
import { pacing } from "../../shared/pacing.ts";
import { useLang } from "../contexts/LanguageContext.tsx";

const BOARD_SLOT_CLASS = "w-[var(--card-md)] h-[calc(var(--card-md)*1.4)] rounded-lg";

interface PokerTableProps {
  /** Replays show the chances to win at every step, not only during an all-in. */
  isReplay?: boolean;
  table: PublicTableState;
  currentUserId: string;
  showBB: boolean;
  fourColorDeck: boolean;
  reactions: EmojiReaction[];
  onClickEmptySeat: (seatIndex: number) => void;
  onRabbitHunt: () => void;
  onStartGame: () => void;
  onTogglePause: (paused: boolean) => void;
  /** Local copy of the viewer's own hole cards (kept after folding). */
  myHoleCards?: Card[] | null;
}

/** Size of the space the table may use, kept up to date. */
function useAvailableSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 1024, height: 680 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = el;
      if (width === 0 || height === 0) return;
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, size };
}

/** Where a seat's bet sits: in front of the player, clear of cards and other seats. */
function getBetPosition(pos: SeatAnchor, isHero: boolean, layout: TableLayout): CSSProperties {
  const at = (dx: number, dy: number) => ({
    left: `calc(${pos.left}% + ${Math.round(dx)}px)`,
    top: `calc(${pos.top}% + ${Math.round(dy)}px)`,
  });
  const landscape = layout.mode === "landscape";
  if (isHero) return at(0, !layout.compact ? -112 : landscape ? -58 : -98);
  if (layout.compact) {
    const inward = pos.left < 50 ? 1 : -1;
    if (pos.top < 20) return at(0, 63);
    if (landscape) return pos.top > 60 ? at(inward * 75, -36) : at(inward * 8, 63);
    return pos.top > 70 ? at(inward * 8, 63) : at(inward * 84, 8);
  }
  const vx = (layout.center.left - pos.left) * 1.7;
  const vy = layout.center.top - pos.top;
  const length = Math.hypot(vx, vy) || 1;
  return at((vx / length) * 125, (vy / length) * 72);
}

/** A bet in front of a player. When the street ends it slides into the pot. */
function BetPill({
  amount,
  position,
  center,
  label,
}: {
  amount: number;
  position: CSSProperties;
  center: SeatAnchor;
  label: (amount: number) => string;
}) {
  const [collecting, setCollecting] = useState<number | null>(null);
  const previous = useRef(amount);

  useEffect(() => {
    const before = previous.current;
    previous.current = amount;
    if (amount > 0 || before === 0) {
      setCollecting(null);
      return;
    }
    setCollecting(before);
    const timer = window.setTimeout(() => setCollecting(null), 450);
    return () => window.clearTimeout(timer);
  }, [amount]);

  const shown = amount > 0 ? amount : collecting;
  if (shown === null) return null;
  const style: CSSProperties =
    amount > 0
      ? position
      : { left: `${center.left}%`, top: `calc(${center.top}% - 60px)`, opacity: 0 };

  return (
    <div
      style={style}
      className="absolute z-30 -translate-x-1/2 -translate-y-1/2 pointer-events-none transition-all duration-[420ms] ease-in"
    >
      <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-chip text-chip-ink text-xs font-mono font-bold whitespace-nowrap">
        <span className="w-2 h-2 rounded-full bg-danger" />
        {label(shown)}
      </span>
    </div>
  );
}

function actionChipClass(action: string): string {
  switch (action) {
    case "All-In":
      return "bg-danger text-white";
    case "Bet":
    case "Raise":
      return "bg-[#f2681c] text-chip-ink";
    case "Call":
      return "bg-[#bfe3d0] text-chip-ink";
    default:
      return "bg-[#2f6350] text-white";
  }
}

function SeatCard({
  seat,
  seatIndex,
  handNumber,
  layout,
  isViewer,
  isDealer,
  isActing,
  winAmount,
  winningCards,
  turnProgress,
  usingTimeBank,
  bigBlind,
  showBB,
  fourColorDeck,
  liveHand,
  dealOffset,
  dealSeatOrder,
  reaction,
  equity,
  isFavourite,
  oddsInline,
  onClickEmpty,
  heroCards,
  dealStepMs,
  dealSeatCount,
}: {
  seat: PublicSeatState | null;
  seatIndex: number;
  handNumber: number;
  layout: TableLayout;
  isViewer: boolean;
  isDealer: boolean;
  isActing: boolean;
  winAmount: number | null;
  winningCards: Set<string> | null;
  turnProgress: number | null;
  usingTimeBank: boolean;
  bigBlind: number;
  showBB: boolean;
  fourColorDeck: boolean;
  liveHand: LiveHandStrength | null;
  dealOffset: { x: number; y: number };
  dealSeatOrder: number;
  reaction?: EmojiReaction;
  /** Chance to win while an all-in is run out. */
  equity: number | null;
  isFavourite: boolean;
  /** Replays: next to the stack, so the action label below the seat stays visible. */
  oddsInline: boolean;
  /** Null when the viewer cannot take this seat. */
  onClickEmpty: (() => void) | null;
  heroCards: Card[] | null;
  dealStepMs: number;
  dealSeatCount: number;
}) {
  const { t, ts } = useLang();
  if (!seat) {
    if (!onClickEmpty) return null;
    return (
      <button
        type="button"
        onClick={onClickEmpty}
        className={`${
          layout.compact ? "w-[80px] h-12 text-[13px]" : "w-28 h-14 text-sm"
        } rounded-full border border-dashed border-line bg-well hover:border-ink font-semibold text-ink cursor-pointer`}
      >
        {t("+ Sit")}
      </button>
    );
  }

  const isFolded = seat.status === "folded";
  const isWinner = winAmount !== null && winAmount > 0;
  const compact = layout.compact && !isViewer;
  // Little height when the phone is sideways: own cards sit beside the name
  const sideBySide = isViewer && layout.mode === "landscape";
  const ownFoldedCards = isViewer && isFolded ? heroCards : null;
  const anyShown = Boolean(seat.visibleCards?.some(Boolean));
  const shownFolded = isFolded && !isViewer && anyShown;
  const showHoleCards =
    (seat.holeCardsCount > 0 && !isFolded) || ownFoldedCards !== null || shownFolded;
  const holeCount = ownFoldedCards
    ? 2
    : shownFolded
      ? (seat.visibleCards?.length ?? 2)
      : seat.holeCardsCount;

  // One label per seat. Amounts are already shown by the bet in front of it.
  const action = seat.sittingOut
    ? t("Away")
    : isFolded
      ? anyShown
        ? t("Shown")
        : "Fold"
      : seat.status === "all_in"
        ? "All-In"
        : (seat.lastActionLabel?.split(" ")[0] ?? null);

  const stackText = formatChips(seat.stack, bigBlind, showBB);
  const oddsColor = isFavourite
    ? "bg-chip text-chip-ink"
    : isActing
      ? "bg-[#17181c] text-white"
      : "bg-white text-[#17181c]";

  // Never over the viewer's own cards
  const reactionPlace = !isViewer
    ? isFolded
      ? "-top-6 -left-6"
      : "-top-10 -left-4"
    : sideBySide
      ? "-top-9 right-12"
      : "top-2 -left-10";

  return (
    <div
      className={`relative flex items-center select-none ${sideBySide ? "gap-2" : "flex-col"}`}
    >
      {isWinner && !isViewer && (
        <div className={`absolute z-40 px-2 rounded-full bg-chip text-chip-ink font-extrabold font-mono animate-payout-float pointer-events-none whitespace-nowrap ${
            layout.compact ? "-bottom-2.5 text-xs leading-4" : "-top-6 text-sm py-0.5"
          }`}
        >
          +{formatChips(winAmount, bigBlind, showBB)}
        </div>
      )}

      {/* Stable keys so faceDown -> faceUp flips instead of remounting */}
      {showHoleCards && (
        <div className={`flex z-10 ${sideBySide ? "gap-1" : isViewer ? "gap-1 mb-1" : "-space-x-2 mb-0.5"}`}>
          {Array.from({ length: holeCount }).map((_, idx) => {
            const serverCard = seat.visibleCards?.[idx] ?? null;
            const card = ownFoldedCards ? (ownFoldedCards[idx] ?? null) : serverCard;
            const isFaceDown = !card;
            const dimmed = ownFoldedCards !== null && !serverCard;
            return (
              <div
                key={`${handNumber}-${seatIndex}-${idx}`}
                className={dimmed ? "opacity-45 grayscale-[35%]" : undefined}
              >
                <PlayingCard
                  card={card}
                  faceDown={isFaceDown}
                  fourColor={fourColorDeck}
                  size={isViewer ? "hero" : "xs"}
                  dealOffset={{ ...dealOffset, rotate: idx === 0 ? -8 : 8 }}
                  delayMs={(idx * dealSeatCount + dealSeatOrder) * dealStepMs}
                  flipOnMount={!isFaceDown && (isViewer || shownFolded)}
                  highlight={isWinner && card !== null && Boolean(winningCards?.has(cardKey(card)))}
                  dimmed={
                    isWinner && card !== null && winningCards !== null && !winningCards.has(cardKey(card))
                  }
                />
              </div>
            );
          })}
        </div>
      )}

      <div
        className={`relative rounded-lg border-2 text-center ${
          compact
            ? "w-[84px] px-0.5 pt-1 pb-2"
            : layout.compact
              ? "w-[132px] px-2 pt-1 pb-2"
              : "min-w-[132px] max-w-[176px] px-2.5 pt-1.5 pb-2.5"
        } ${
          isWinner
            ? "bg-seat border-chip"
            : isActing
              ? `paper-always border-white ${isViewer ? "turn-glow" : ""}`
              : "bg-seat border-transparent"
        } ${!isWinner && (isFolded || seat.sittingOut) ? "opacity-50" : ""}`}
      >
        <div className="flex items-center justify-center gap-1 min-w-0">
          {!seat.isConnected && (
            <span title={t("Disconnected")} className="shrink-0 w-2 h-2 rounded-full bg-danger" />
          )}
          <span
            className={`truncate font-semibold text-ink ${
              compact
                ? seat.displayName.length > 10
                  ? "text-[11px] leading-4 tracking-tight"
                  : "text-xs leading-4"
                : "text-sm leading-5"
            }`}
          >
            {seat.displayName}
          </span>
        </div>
        <div
          className={`flex items-center justify-center gap-1 font-mono font-bold text-ink leading-tight whitespace-nowrap ${
            !compact
              ? equity !== null && oddsInline && stackText.length + formatEquity(equity).length > 9
                ? "text-sm leading-5"
                : "text-base"
              : equity === null || !oddsInline
                ? "text-sm"
                : stackText.length + formatEquity(equity).length > 9
                  ? "text-[10px] tracking-tight leading-[17.5px]"
                  : "text-xs leading-[17.5px]"
          }`}
        >
          {stackText}
          {equity !== null && oddsInline && (
            <span
              title={t("Chance to win")}
              className={`rounded-full font-extrabold tabular-nums ${oddsColor} ${
                compact ? "px-[3px] text-[10px] leading-[14px]" : "px-1 text-xs leading-[18px]"
              }`}
            >
              {formatEquity(equity)}
            </span>
          )}
        </div>
        {(seat.pendingRebuyChips ?? 0) > 0 && (
          <div
            title={t("Added next hand")}
            className="font-mono text-[10px] font-semibold text-warn leading-tight"
          >
            +{formatChips(seat.pendingRebuyChips!, bigBlind, showBB)}
          </div>
        )}
        {isWinner && isViewer ? (
          <div className="font-mono text-sm leading-[18px] font-extrabold text-warn">
            +{formatChips(winAmount, bigBlind, showBB)}
          </div>
        ) : liveHand && !isFolded && (
          <div className="mt-0.5 text-[11px] font-medium text-ink-2 truncate">
            {ts(liveHand.detail)}
          </div>
        )}

        {equity !== null && !oddsInline ? (
          <span
            title={t("Chance to win")}
            className={`absolute left-1/2 -translate-x-1/2 -bottom-3 min-w-11 px-2 rounded-full text-[13px] leading-5 font-extrabold tabular-nums whitespace-nowrap ${oddsColor}`}
          >
            {formatEquity(equity)}
          </span>
        ) : isActing && turnProgress !== null ? (
          <div className="absolute inset-x-1 bottom-0.5 h-1 rounded-full bg-well-2 overflow-hidden">
            <div
              className={`h-full transition-[width] duration-150 ease-linear ${
                usingTimeBank || turnProgress < 0.25 ? "bg-danger" : "bg-[#0e3b2c]"
              }`}
              style={{ width: `${Math.min(1, turnProgress) * 100}%` }}
            />
          </div>
        ) : (
          action &&
          !(isWinner && layout.compact) && (
            <span
              key={`${handNumber}-${seat.lastActionLabel ?? action}`}
              className={`absolute left-1/2 -translate-x-1/2 -bottom-2 px-1.5 rounded text-[11px] leading-4 font-bold whitespace-nowrap ${actionChipClass(action)}`}
            >
              {action}
            </span>
          )
        )}

        {reaction && (
          <div
            key={reaction.id}
            className={`absolute ${reactionPlace} z-40 w-11 h-11 rounded-full bg-white flex items-center justify-center text-[28px] leading-none animate-reaction-float pointer-events-none`}
          >
            {reaction.emoji}
          </div>
        )}
        {/* Beside the cards, clear of the name. Sideways, the viewer's own cards need that spot. */}
        {!sideBySide && (
          <span className={`absolute ${isViewer ? "top-1/2 -translate-y-1/2 -left-3.5" : "-top-[18px] -left-1"}`}>
            <Portrait
              name={seat.displayName}
              avatar={seat.avatarUrl}
              className={isViewer ? "w-7 h-7 text-base" : "w-5 h-5 text-xs"}
            />
          </span>
        )}
        {isDealer && (
          <span
            title="Dealer"
            className={`absolute ${isViewer ? "top-1/2 -translate-y-1/2 -right-3" : "-top-2 -right-2"} w-5 h-5 rounded-full bg-chip-ink border border-white text-white text-[11px] font-black flex items-center justify-center`}
          >
            D
          </span>
        )}
      </div>
    </div>
  );
}

export function PokerTable({
  table,
  currentUserId,
  showBB,
  fourColorDeck,
  reactions,
  onClickEmptySeat,
  onRabbitHunt,
  onStartGame,
  onTogglePause,
  myHoleCards = null,
  isReplay = false,
}: PokerTableProps) {
  const { t, ts } = useLang();
  const [now, setNow] = useState(() => Date.now());
  const speed = table.config.gameSpeed;
  const dealStepMs = pacing("dealCardMs", speed);
  const flopStaggerMs = pacing("flopCardStaggerMs", speed);
  const potFlyMs = pacing("potDistributionMs", speed);
  const { ref: areaRef, size } = useAvailableSize();

  useEffect(() => {
    if (table.turnDeadline === null && table.showWindowDeadline === null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 150);
    return () => clearInterval(id);
  }, [table.turnDeadline, table.showWindowDeadline]);

  const viewerSeatIdx = table.seats.findIndex((s) => s?.userId === currentUserId);
  const viewerSeat = viewerSeatIdx >= 0 ? table.seats[viewerSeatIdx] : null;
  const viewerLiveHand =
    viewerSeat &&
    viewerSeat.status !== "folded" &&
    viewerSeat.visibleCards?.length === 2 &&
    viewerSeat.visibleCards[0] &&
    viewerSeat.visibleCards[1]
      ? evaluateLiveHand(
          [viewerSeat.visibleCards[0], viewerSeat.visibleCards[1]],
          table.board
        )
      : null;
  // Seat order from the bottom, clockwise. A seated player only sees taken seats, spread
  // evenly; everyone else also sees the free seats they can pick.
  const seatOrder = table.seats
    .map((_, i) => (i + Math.max(0, viewerSeatIdx)) % table.seats.length)
    .filter((i) => viewerSeatIdx === -1 || table.seats[i] !== null);
  const layout = computeTableLayout(size.width, size.height, Math.max(2, seatOrder.length));
  const { compact, center, seats: positions } = layout;
  const cards = compact ? CARD_WIDTHS.compact : CARD_WIDTHS.regular;
  // Between the side seats. Wide tables fit the result and buttons on one line.
  const messageWidth =
    layout.mode === "portrait" ? 180 : layout.mode === "landscape" ? 300 : layout.width * 0.6;
  const bb = table.config.bigBlind;
  const totalPot = table.pots.reduce((sum, p) => sum + p.amount, 0);
  const isViewerHost = table.hostId === currentUserId;
  const readyPlayersCount = table.seats.filter(
    (s) => s !== null && !s.sittingOut && s.stack > 0
  ).length;

  const turnProgress = (() => {
    if (table.turnDeadline === null) return null;
    const totalMs =
      (table.usingTimeBank
        ? Math.max(1, table.config.timeBankSeconds)
        : Math.max(1, table.config.turnTimerSeconds)) * 1000;
    return Math.max(0, (table.turnDeadline - now) / totalMs);
  })();

  const nextHandCountdown = (() => {
    if (
      table.street !== "showdown" ||
      table.showWindowDeadline === null ||
      table.paused ||
      !table.gameStarted ||
      readyPlayersCount < 2
    ) {
      return null;
    }
    return Math.max(1, Math.ceil((table.showWindowDeadline - now) / 1000));
  })();

  const winningCards = useMemo(() => getWinningCards(table), [table]);
  const winnerPayouts = new Map<number, number>();
  for (const w of table.winners) {
    winnerPayouts.set(w.seatIndex, (winnerPayouts.get(w.seatIndex) ?? 0) + w.amount);
  }

  // Two short lines at most; every winner's amount is at their seat as well
  const winnerLines = (() => {
    if (winnerPayouts.size === 0) return null;
    const names = new Set(table.winners.map((w) => w.handName));
    const handName = names.size === 1 ? table.winners[0].handName : undefined;
    const lines = [...winnerPayouts].map(([seatIndex, amount]) =>
      t("{name} wins {amount}", {
        name: table.winners.find((w) => w.seatIndex === seatIndex)!.displayName,
        amount: formatChips(amount, bb, showBB),
      })
    );
    if (lines.length === 2) return lines;
    const first = lines.length === 1 ? lines[0] : t("{n} players win", { n: lines.length });
    return handName ? [first, ts(handName)] : [first];
  })();

  const allIn = isReplay ? getReplayHands(table) : getAllInHands(table);
  const allInKey = allIn && JSON.stringify([allIn.hands, table.board]);
  const equities = useMemo(
    () => (allIn ? computeEquity(allIn.hands, table.board) : null),
    // Same cards, same answer: the table object changes many times a second
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allInKey]
  );
  const equityAt = (seatIndex: number) => {
    const i = allIn?.seats.indexOf(seatIndex) ?? -1;
    return i >= 0 && equities ? equities[i] : null;
  };
  const bestEquity = equities ? Math.max(...equities) : 0;

  // Also after a game that stopped, e.g. when a player lost everything. While a
  // showdown is still being revealed there are no winners yet: show nothing.
  const showLobby =
    !table.gameStarted &&
    (table.street === "idle" || (table.street === "showdown" && table.winners.length > 0));

  return (
    <div ref={areaRef} className="relative w-full h-full">
      <div
        style={
          {
            width: layout.width,
            height: layout.height,
            transform: `translate(-50%, -50%) scale(${layout.scale})`,
            "--card-xs": `${cards.xs}px`,
            "--card-md": `${cards.md}px`,
            "--card-hero": `${cards.hero}px`,
          } as CSSProperties
        }
        className="absolute left-1/2 top-1/2"
      >
        <div
          className={`felt-surface absolute ${
            layout.mode === "portrait"
              ? "inset-x-[9%] top-[6%] bottom-[12%] rounded-[110px]"
              : layout.mode === "landscape"
                ? "inset-x-[5%] top-[8%] bottom-[10%] rounded-[120px]"
                : "inset-x-[6%] top-[9%] bottom-[15%] rounded-full"
          }`}
        />

        {/* Board: fixed in place. Pot sits above it and messages below, so nothing jumps. */}
        <div
          className="absolute z-[25] -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${center.left}%`, top: `${center.top}%` }}
        >
          {totalPot > 0 && (
            <div
              className={`absolute bottom-full left-1/2 -translate-x-1/2 flex flex-col items-center whitespace-nowrap ${
                compact ? "mb-1" : "mb-1 gap-0.5"
              }`}
            >
              <span
                className={`font-display text-ink ${
                  compact ? "text-lg leading-5" : "text-xl leading-6"
                }`}
              >
                {t("Pot {amount}", { amount: formatChips(totalPot, bb, showBB) })}
              </span>
              {table.pots.length > 1 && (
                <span className="text-[11px] leading-4 font-mono text-ink opacity-90">
                  {(table.pots.length > 2 ? table.pots.slice(0, 1) : table.pots)
                    .map(
                      (slice, idx) =>
                        `${idx === 0 ? t("Main") : t("Side {n}", { n: idx })} ${formatChips(slice.amount, bb, showBB)}`
                    )
                    .join(" · ")}
                  {table.pots.length > 2 && ` · ${t("{n} side pots", { n: table.pots.length - 1 })}`}
                </span>
              )}
            </div>
          )}

          <div className={`flex items-center ${compact ? "gap-1" : "gap-2"}`}>
            {table.board.map((card, idx) => (
              <PlayingCard
                key={`${table.handNumber}-board-${idx}`}
                card={card}
                fourColor={fourColorDeck}
                size="md"
                flipOnMount
                dealOffset={{ x: 0, y: -32, rotate: 0 }}
                delayMs={idx < 3 ? idx * flopStaggerMs : 0}
                highlight={winningCards?.has(cardKey(card))}
                dimmed={winningCards !== null && !winningCards.has(cardKey(card))}
              />
            ))}
            {table.rabbitHuntCards.map((card, idx) => (
              <PlayingCard
                key={`${table.handNumber}-rabbit-${idx}`}
                card={card}
                fourColor={fourColorDeck}
                size="md"
                ghost
                flipOnMount
                dealOffset={{ x: 0, y: -28, rotate: 0 }}
                delayMs={idx * 110}
              />
            ))}
            {Array.from({
              length: Math.max(0, 5 - table.board.length - table.rabbitHuntCards.length),
            }).map((_, idx) => (
              <div key={`empty-${idx}`} className={`${BOARD_SLOT_CLASS} bg-black/10`} />
            ))}
          </div>

          <div
            style={{ width: messageWidth }}
            className={`absolute top-full left-1/2 -translate-x-1/2 ${
              layout.mode === "landscape" ? "mt-1 gap-1" : "mt-2 gap-1.5"
            } flex ${layout.mode === "regular" ? "" : "flex-wrap"} items-center justify-center`}
          >
            {winnerLines && (
              <div
                className={`min-w-0 max-w-full px-2 rounded-lg bg-chip tracking-tight text-chip-ink text-center whitespace-nowrap ${
                  layout.mode === "landscape"
                    ? "py-0.5 text-[11px] leading-[13px]"
                    : compact
                      ? "py-1 text-xs"
                      : "py-1 text-sm"
                }`}
              >
                {winnerLines.map((line, i) => (
                  <div key={i} className={`truncate ${i === 0 ? "font-bold" : "font-medium"}`}>
                    {line}
                  </div>
                ))}
              </div>
            )}

            <div className="shrink-0 flex flex-wrap items-center justify-center gap-1.5">
              {/* One line only: after a stopped game the players' cards are still below it */}
              {showLobby &&
                (isViewerHost && readyPlayersCount >= 2 ? (
                  <button
                    type="button"
                    onClick={onStartGame}
                    className="min-h-11 flex items-center gap-1 px-4 rounded-full bg-key hover:bg-key-2 text-on-key text-sm font-bold whitespace-nowrap cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {t("Start Game")} ({readyPlayersCount})
                  </button>
                ) : (
                  <span className="px-3 py-1.5 rounded-lg bg-well border border-line text-xs text-ink-2 whitespace-nowrap">
                    {readyPlayersCount < 2
                      ? t("Waiting for players ({n}/2)", { n: readyPlayersCount })
                      : t("Waiting for the host to start")}
                  </span>
                ))}

              {table.gameStarted && table.paused && (
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-well border border-warn/35 text-xs sm:text-sm font-semibold text-warn">
                  <Pause className="w-3.5 h-3.5" />
                  <span>{t("Paused")}</span>
                  {isViewerHost && (
                    <button
                      type="button"
                      onClick={() => onTogglePause(false)}
                      className="ml-1 px-3 min-h-9 whitespace-nowrap rounded-full bg-key hover:bg-key-2 text-on-key text-xs font-bold cursor-pointer"
                    >
                      {t("Resume")}
                    </button>
                  )}
                </div>
              )}

              {nextHandCountdown !== null && (
                <div className={`flex items-center ${compact ? "gap-1.5 px-1.5" : "gap-2 px-2.5"} ${layout.mode === "landscape" ? "py-0" : "py-1"} rounded-lg bg-well border border-line text-xs text-ink`}>
                  <span className="tabular-nums whitespace-nowrap">
                      {t(compact ? "Next in {n}s" : "Next hand in {n}s", { n: nextHandCountdown })}
                    </span>
                  {isViewerHost && (
                    <button
                      type="button"
                      onClick={onStartGame}
                      className="px-2.5 min-h-9 whitespace-nowrap rounded-full bg-key hover:bg-key-2 text-on-key text-xs font-bold cursor-pointer"
                    >
                      {t("Deal Now")}
                    </button>
                  )}
                </div>
              )}

              {table.canRabbitHunt && (
                <button
                  type="button"
                  onClick={onRabbitHunt}
                  className="min-h-9 flex items-center gap-1 px-2.5 py-1 rounded-full bg-well hover:bg-well-2 border border-line text-xs font-semibold text-warn cursor-pointer"
                >
                  <Rabbit className="w-3.5 h-3.5" />
                  Rabbit Hunt
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Corner notes, away from the action */}
        {!compact && table.burnCards.length > 0 && (
          <div className="absolute z-10 top-0 right-0 flex items-center gap-1">
            <span className="text-[10px] font-semibold text-ink-2">Burn</span>
            {table.burnCards.map((card, idx) => (
              <PlayingCard
                key={`${table.handNumber}-burn-${idx}`}
                card={card}
                fourColor={fourColorDeck}
                size="xs"
                animate={false}
                ghost
              />
            ))}
          </div>
        )}
        {!compact && table.spectatorCount > 0 && (
          <span className="flex absolute z-10 top-0 left-0 items-center gap-1 text-xs text-ink-2">
            <Eye className="w-3.5 h-3.5" /> {t("{n} watching", { n: table.spectatorCount })}
          </span>
        )}

        {/* Pot chips flying to the winner(s) */}
        {table.winners.map((w) => {
          const wp = positions[seatOrder.indexOf(w.seatIndex)];
          if (!wp) return null;
          return (
            <div
              key={`fly-${table.handNumber}-${w.seatIndex}`}
              className="absolute z-30 pointer-events-none animate-chip-fly"
              style={
                {
                  "--to-left": `${wp.left}%`,
                  "--to-top": `${wp.top}%`,
                  animationDuration: `${potFlyMs}ms`,
                } as CSSProperties
              }
            >
              <div className="flex -space-x-1.5">
                <span className="w-4 h-4 rounded-full bg-chip border-2 border-warn/35" />
                <span className="w-4 h-4 rounded-full bg-danger border-2 border-bad/35" />
                <span className="w-4 h-4 rounded-full bg-key border-2 border-link/35" />
              </div>
            </div>
          );
        })}

        {table.seats.map((seat, seatIdx) => {
          const displayPosIdx = seatOrder.indexOf(seatIdx);
          const pos = positions[displayPosIdx];
          if (!pos) return null;
          const isViewer = seat?.userId === currentUserId;
          const canSit =
            table.tableStatus !== "inactive" && viewerSeatIdx === -1 && seat === null;

          return (
            <div key={seatIdx}>
              <BetPill
                key={table.handNumber}
                amount={seat?.betThisStreet ?? 0}
                position={getBetPosition(pos, isViewer, layout)}
                center={center}
                label={(amount) => formatChips(amount, bb, showBB)}
              />
              <div
                style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
              >
                <SeatCard
                  seat={seat}
                  seatIndex={seatIdx}
                  handNumber={table.handNumber}
                  layout={layout}
                  isViewer={isViewer}
                  isDealer={table.dealerSeat === seatIdx}
                  isActing={table.actingSeat === seatIdx}
                  winAmount={winnerPayouts.get(seatIdx) ?? null}
                  winningCards={winningCards}
                  equity={equityAt(seatIdx)}
                  oddsInline={isReplay}
                  isFavourite={equityAt(seatIdx) === bestEquity}
                  turnProgress={table.actingSeat === seatIdx ? turnProgress : null}
                  usingTimeBank={table.usingTimeBank}
                  bigBlind={bb}
                  showBB={showBB}
                  fourColorDeck={fourColorDeck}
                  liveHand={isViewer ? viewerLiveHand : null}
                  dealOffset={{
                    x: Math.round((50 - pos.left) * (compact ? 2.4 : 4.2)),
                    y: Math.round((50 - pos.top) * (compact ? 2.6 : 3.2)),
                  }}
                  dealSeatOrder={displayPosIdx}
                  reaction={reactions.filter((r) => r.seatIndex === seatIdx).slice(-1)[0]}
                  onClickEmpty={canSit ? () => onClickEmptySeat(seatIdx) : null}
                  heroCards={isViewer ? myHoleCards : null}
                  dealStepMs={dealStepMs}
                  dealSeatCount={Math.max(1, table.seats.filter((x) => x !== null).length)}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

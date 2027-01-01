import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Check, Rabbit, Eye, Play, Pause, Share2 } from "lucide-react";
import type {
  Card,
  ChatMessage,
  EmojiReaction,
  PublicSeatState,
  PublicTableState,
} from "../../shared/types.ts";
import { evaluateLiveHand, type LiveHandStrength } from "../../shared/evaluator.ts";
import {
  companionBoost,
  companionId,
  companionMood,
  type CompanionBoost,
  type CompanionMood,
} from "../../shared/companion.ts";
import { formatChips, formatStakesLabel } from "../lib/format.ts";
import { cardKey, getWinningCards } from "../lib/winningCards.ts";
import {
  CARD_WIDTHS,
  chatPlace,
  type ChatPlace,
  companionPlace,
  computeTableLayout,
  type SeatAnchor,
  type TableLayout,
} from "../lib/tableLayout.ts";
import { getAllInHands, getReplayHands } from "../lib/equity.ts";
import { useEquity } from "../lib/useEquity.ts";
import { useSecondsLeft } from "../lib/useSecondsLeft.ts";
import { Companion } from "./Companion.tsx";
import { Portrait } from "./Cover.tsx";
import { ChatBubble } from "./ChatBubble.tsx";
import { FitText } from "./FitText.tsx";
import { Odds } from "./Odds.tsx";
import { shortName } from "../lib/shortName.ts";
import { PlayingCard } from "./PlayingCard.tsx";
import { ReactionGrid } from "./QuickReactions.tsx";
import { usePopover } from "../lib/usePopover.ts";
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
  /** New messages, shown for a few seconds at the seat of whoever wrote them. */
  chatBubbles?: ChatMessage[];
  hideCompanions?: boolean;
  /** Set when the viewer may tap another player to throw a reaction at them. */
  onReactTo?: (seatIndex: number, emoji: string) => void;
  onClickEmptySeat: (seatIndex: number) => void;
  onRabbitHunt: () => void;
  onStartGame: () => void;
  onTogglePause: (paused: boolean) => void;
  /** Copies the invite link; shown on phones while the table is waiting. */
  onInvite?: () => void;
  inviteCopied?: boolean;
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

/**
 * Places for the chat bubbles, by message. A new one keeps clear of those already
 * there, and none moves when another one goes away.
 */
function useChatPlaces(
  layout: TableLayout,
  messages: ChatMessage[],
  seatIndexes: number[],
  hasCompanion: (message: ChatMessage) => boolean
) {
  const places = useRef(new Map<string, { seatIndex: number; place: ChatPlace }>());
  const shape = useRef("");
  const newShape = `${layout.mode} ${layout.width} ${layout.height} ${layout.seats.length}`;
  if (shape.current !== newShape) {
    shape.current = newShape;
    places.current.clear();
  }
  for (const id of places.current.keys()) {
    if (!messages.some((m) => m.id === id)) places.current.delete(id);
  }
  messages.forEach((m, i) => {
    const seatIndex = seatIndexes[i];
    if (seatIndex < 0) {
      places.current.delete(m.id);
    } else if (places.current.get(m.id)?.seatIndex !== seatIndex) {
      places.current.delete(m.id);
      const place = chatPlace(layout, seatIndex, m.text, [...places.current.values()], hasCompanion(m));
      places.current.set(m.id, { seatIndex, place });
    }
  });
  return places.current;
}

/** Seats on the right half keep their cards at the outer edge, like the ones on the left. */
const isMirrored = (pos: SeatAnchor) => pos.left > 55;
const isMiddle = (pos: SeatAnchor) => pos.left >= 45 && pos.left <= 55;

/** A place on the table as "x, y" in px, for a transform. */
const onTable = (pos: SeatAnchor, layout: TableLayout, dx = 0, dy = 0) =>
  `${Math.round((pos.left / 100) * layout.width + dx)}px, ${Math.round((pos.top / 100) * layout.height + dy)}px`;

/** Room for the odds at the outer edge under a phone seat. */
const ODDS_WIDTH = 42;

/**
 * Where a seat's bet sits. On phones every seat has its own spot beside its cards, right
 * above the name box, so bets never land on another player. Face-up cards are as wide as
 * the seat: then the bet goes below the name box, next to the odds. The same when a
 * companion stands beside the cards.
 * In px and as a transform, so the browser can slide it without a new layout.
 */
function getBetPosition(
  pos: SeatAnchor,
  isHero: boolean,
  cardsUp: boolean,
  hasCompanion: boolean,
  layout: TableLayout
): CSSProperties {
  const at = (dx: number, dy: number, align = "-50%") => ({
    transform: `translate(${onTable(pos, layout, dx, dy)}) translate(${align}, -50%)`,
  });
  if (isHero) {
    return at(0, layout.compact ? -(layout.heroSeat.panel + layout.heroSeat.peek) / 2 - 12 : -112);
  }
  if (layout.compact) {
    const { width, panel, peek, card } = layout.seat;
    const half = (panel + peek) / 2;
    const topMiddle = isMiddle(pos) && pos.top < 50;
    if (cardsUp || (hasCompanion && !topMiddle)) {
      return isMirrored(pos)
        ? at(width / 2 - ODDS_WIDTH, half + 10, "-100%")
        : at(ODDS_WIDTH - width / 2, half + 10, "0%");
    }
    // Sideways the pot is close below that seat
    if (topMiddle) return at(0, half + (layout.mode === "portrait" ? 18 : 10));
    const dx = card * 2 - 8 + 6 - width / 2;
    const dy = peek / 2 - half - 1;
    return isMirrored(pos) ? at(-dx, dy, "-100%") : at(dx, dy, "0%");
  }
  const vx = (layout.center.left - pos.left) * 1.7;
  const vy = layout.center.top - pos.top;
  const length = Math.hypot(vx, vy) || 1;
  // Face-up cards come with a row of badges below the seat
  return at((vx / length) * 146, (vy / length) * (cardsUp ? 90 : 72));
}

/** A bet in front of a player. When the street ends it slides into the pot. */
function BetPill({
  amount,
  position,
  pot,
  compact,
  tight,
  label,
}: {
  amount: number;
  position: CSSProperties;
  /** Where the pot is, as "x, y". */
  pot: string;
  compact: boolean;
  /** Little room to the next player: long amounts get smaller sooner. */
  tight: boolean;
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
      : { transform: `translate(${pot}) translate(-50%, -50%)`, opacity: 0 };

  return (
    <div
      style={style}
      className="absolute left-0 top-0 z-30 pointer-events-none transition-[transform,opacity] duration-[420ms] ease-in-out"
    >
      <span
        className={`flex items-center gap-1 rounded-full bg-chip text-chip-ink font-mono font-bold whitespace-nowrap ${
          compact
            ? `leading-[18px] ${label(shown).length > (tight ? 5 : 7) ? "px-1 text-[9px] tracking-tight" : "px-1.5 text-xs"}`
            : "px-2 py-0.5 text-xs"
        }`}
      >
        {!compact && <span className="w-2 h-2 rounded-full bg-danger" />}
        {label(shown)}
      </span>
    </div>
  );
}

/** Time left to act. The browser runs it by itself, without drawing the table again. */
function TurnBar({
  deadline,
  totalMs,
  timeBank,
  compact,
}: {
  deadline: number;
  totalMs: number;
  timeBank: boolean;
  compact: boolean;
}) {
  const [low, setLow] = useState(false);
  const delay = useMemo(() => Math.min(0, deadline - totalMs - Date.now()), [deadline, totalMs]);

  useEffect(() => {
    const msUntilLow = deadline - totalMs / 4 - Date.now();
    setLow(msUntilLow <= 0);
    if (msUntilLow <= 0) return;
    const timer = window.setTimeout(() => setLow(true), msUntilLow);
    return () => window.clearTimeout(timer);
  }, [deadline, totalMs]);

  return (
    <div
      className={`absolute inset-x-1 rounded-full bg-well-2 overflow-hidden ${
        compact ? "bottom-0 h-[3px]" : "bottom-0.5 h-1"
      }`}
    >
      <div
        className={`h-full origin-left animate-turn-bar ${timeBank || low ? "bg-danger" : "bg-[#0e3b2c]"}`}
        style={{ animationDuration: `${totalMs}ms`, animationDelay: `${delay}ms` }}
      />
    </div>
  );
}

/** Counts down on its own, without drawing the table again. */
function SecondsLeft({ deadline, text }: { deadline: number; text: (n: number) => string }) {
  return <>{text(Math.max(1, useSecondsLeft(deadline) ?? 1))}</>;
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
  turnDeadline,
  turnMs,
  usingTimeBank,
  bigBlind,
  showBB,
  fourColorDeck,
  liveHand,
  handTag,
  mirrored,
  dealOffset,
  dealSeatOrder,
  reaction,
  chat,
  chatAt,
  mood,
  boost,
  pos,
  equity,
  isFavourite,
  isReplay,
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
  /** Only for the player who has to act. */
  turnDeadline: number | null;
  turnMs: number;
  usingTimeBank: boolean;
  bigBlind: number;
  showBB: boolean;
  fourColorDeck: boolean;
  liveHand: LiveHandStrength | null;
  /** The viewer's hand in words, for the tag on a compact seat. */
  handTag: string | null;
  /** Cards at the right edge instead of the left. */
  mirrored: boolean;
  dealOffset: { x: number; y: number };
  dealSeatOrder: number;
  reaction?: EmojiReaction;
  chat?: ChatMessage;
  /** Where the message goes; missing for the viewer's own. */
  chatAt?: ChatPlace;
  /** Null when companions are hidden. */
  mood: CompanionMood | null;
  boost: CompanionBoost;
  pos: SeatAnchor;
  /** Chance to win, from the moment an all-in is called until the next hand. */
  equity: number | null;
  isFavourite: boolean;
  isReplay: boolean;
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
        // Where the name box of whoever sits here will be
        style={layout.compact ? { transform: `translateY(${layout.seat.peek / 2}px)` } : undefined}
        className={`${
          layout.compact ? "w-[84px] h-12 text-[13px]" : "w-28 h-14 text-sm"
        } rounded-full border border-dashed border-line bg-well hover:border-ink font-semibold text-ink cursor-pointer`}
      >
        {t("+ Sit")}
      </button>
    );
  }

  const isFolded = seat.status === "folded";
  const isWinner = winAmount !== null && winAmount > 0;
  const compact = layout.compact;
  const ownCompact = compact && isViewer;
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
  const winText = `+${formatChips(winAmount ?? 0, bigBlind, showBB)}`;
  const oddsColor = isFavourite
    ? "bg-chip text-chip-ink"
    : isActing
      ? "bg-[#17181c] text-white"
      : "bg-white text-[#17181c]";

  const { width: seatWidth, panel: panelHeight, peek, card: seatCard } = isViewer
    ? layout.heroSeat
    : layout.seat;

  // On phones both belong under the seat
  const oddsInPayout = compact && isWinner && !isViewer && equity !== null;

  // Never over the viewer's own cards
  const reactionPlace = isViewer
    ? compact
      ? "-top-9 -left-12"
      : "top-2 -left-10"
    : compact
      ? "-top-9 left-5"
      : isFolded
        ? "-top-6 -left-6"
        : "-top-10 -left-4";

  const companion = mood && companionId(seat.companion);
  // Face-up cards need the whole seat: the companion then takes the portrait's place
  const companionInPanel = compact && !isViewer && anyShown;
  let companionStyle: CSSProperties | undefined;
  if (compact && !companionInPanel) {
    const place = companionPlace(pos, isViewer, layout);
    companionStyle = {
      width: place.width,
      height: place.height,
      left: seatWidth / 2 + place.x - place.width / 2,
      top: (panelHeight + peek) / 2 + place.y - place.height / 2,
    };
  }

  return (
    <div
      className="relative flex items-center select-none flex-col"
      style={compact ? { width: seatWidth, height: panelHeight + peek } : undefined}
    >
      {isWinner && !isViewer && (
        // The odds stay where they were; the row grows towards the middle of the table
        <div
          className={`absolute z-40 flex gap-0.5 font-extrabold pointer-events-none whitespace-nowrap ${
            compact ? `-bottom-4 text-xs leading-4 ${oddsInPayout ? (mirrored ? "right-0 flex-row-reverse" : "left-0") : ""}` : "-top-6 text-sm"
          }`}
        >
          {oddsInPayout && (
            <Odds share={equity} className={`min-w-9 px-1 ${oddsColor}`} />
          )}
          <span
            className={`rounded-full bg-chip text-chip-ink font-mono animate-payout-float ${
              !compact
                ? "px-2 py-0.5"
                : !oddsInPayout
                  ? "px-2"
                  : winText.length > 7
                    ? "px-1 text-[9px] tracking-tight"
                    : "px-1.5"
            }`}
          >
            {winText}
          </span>
        </div>
      )}

      {companion && !companionInPanel && (
        <Companion
          id={companion}
          mood={mood}
          boost={boost}
          style={companionStyle}
          className={`absolute ${
            compact
              ? ""
              : isViewer
                ? "left-full ml-3 bottom-0 w-[60px] h-[70px]"
                : "-right-2 top-1.5 w-[42px] h-[49px]"
          }`}
        />
      )}

      {/* The room for the cards is always there: a seat stays put when they come and go.
          Stable keys so faceDown -> faceUp flips instead of remounting */}
      <div
        style={
          compact && !isViewer
            ? ({ "--card-seat": `${anyShown ? seatWidth / 2 - 1 : seatCard}px` } as CSSProperties)
            : undefined
        }
        className={`flex shrink-0 ${
          ownCompact
            ? "absolute top-0 inset-x-0 justify-center -space-x-2"
            : compact
            ? `absolute top-0 ${
                anyShown ? "inset-x-0 justify-between" : `-space-x-2 ${mirrored ? "right-0.5" : "left-0.5"}`
              }`
            : isViewer
              ? "z-10 gap-1 h-[calc(var(--card-hero)*1.4)] mb-1"
              : "z-10 -space-x-2 mb-0.5 h-[calc(var(--card-xs)*1.4)]"
        }`}
      >
        {showHoleCards &&
          Array.from({ length: holeCount }).map((_, idx) => {
            const serverCard = seat.visibleCards?.[idx] ?? null;
            const card = ownFoldedCards ? (ownFoldedCards[idx] ?? null) : serverCard;
            const isFaceDown = !card;
            const dimmed = ownFoldedCards !== null && !serverCard;
            return (
              <div
                key={`${handNumber}-${seatIndex}-${idx}`}
                className={`${dimmed ? "opacity-45 grayscale-[35%]" : ""} ${
                  ownCompact ? (idx === 0 ? "-rotate-3" : "rotate-3") : ""
                }`}
              >
                <PlayingCard
                  card={card}
                  faceDown={isFaceDown}
                  fourColor={fourColorDeck}
                  size={isViewer ? "hero" : compact ? "seat" : "xs"}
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

      {/* On top of the card backs, so it hides neither the name nor the chips */}
      {compact && !isViewer && action && !anyShown && !isActing && !isWinner && (
        <span
          key={`action-${handNumber}-${seat.lastActionLabel ?? action}`}
          style={{ top: peek / 2 - 9, width: seatCard * 2 - 8 }}
          className={`absolute z-20 ${mirrored ? "right-0.5" : "left-0.5"} flex justify-center`}
        >
          <span
            className={`px-1.5 rounded text-[11px] leading-4 font-bold whitespace-nowrap ${actionChipClass(action)}`}
          >
            {action}
          </span>
        </span>
      )}

      {ownCompact && (handTag || (action && !isActing)) && (
        <span
          style={{ top: peek - 10 }}
          className={`absolute z-20 -right-2 max-w-[136px] px-1.5 rounded text-[11px] leading-4 font-bold truncate ${
            handTag ? "bg-[#2f6350] text-white" : actionChipClass(action!)
          }`}
        >
          {handTag ?? action}
        </span>
      )}

      {chat && chatAt && <ChatBubble key={chat.id} text={chat.text} place={chatAt} compact={compact} />}

      <div
        style={compact ? { height: panelHeight } : undefined}
        className={`rounded-lg border-2 ${
          compact
            ? "absolute z-10 bottom-0 inset-x-0 px-1.5 pt-0.5 text-left"
            : "relative text-center"
        } ${
          compact
            ? ""
            : "min-w-[132px] max-w-[176px] px-2.5 pt-1.5 pb-2.5"
        } ${
          isWinner
            ? "bg-seat border-chip"
            : isActing
              ? `paper-always border-white ${isViewer ? "turn-glow" : ""}`
              : "bg-seat border-transparent"
        } ${!isWinner && (isFolded || seat.sittingOut) ? (compact ? "*:opacity-50" : "opacity-50") : ""}`}
      >
        <div className={`flex items-center gap-1 min-w-0 ${compact ? "" : "justify-center"}`}>
          {!seat.isConnected && (
            <span title={t("Disconnected")} className="shrink-0 w-2 h-2 rounded-full bg-danger" />
          )}
          {compact ? (
            <FitText
              text={shortName(seat.displayName, isViewer ? 20 : 14)}
              title={seat.displayName}
              width={seatWidth - 16 - (seat.isConnected ? 0 : 12)}
              size={12}
              min={9}
              className="font-semibold text-ink leading-4 tracking-tight"
            />
          ) : (
            <span className="truncate font-semibold text-ink text-sm leading-5">
              {seat.displayName}
            </span>
          )}
        </div>
        <div
          className={`flex items-center gap-1 font-mono font-bold text-ink leading-tight whitespace-nowrap ${
            compact ? "text-sm leading-4" : "text-base"
          } ${compact ? "" : "justify-center"}`}
        >
          {compact ? (
            <FitText
              text={stackText}
              // Up to the portrait, or to the winnings
              width={ownCompact ? (isWinner ? 46 : 70) : seatWidth - 36}
              size={14}
              min={8}
              className="leading-4"
            />
          ) : (
            stackText
          )}
          {isWinner && ownCompact && (
            <span className="px-1 rounded bg-chip text-chip-ink leading-4 font-extrabold">
              <FitText
                text={winText}
                width={42}
                size={12}
                min={8}
                className="leading-4"
              />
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
        {compact ? null : isWinner && isViewer ? (
          <div className="font-mono text-sm leading-[18px] font-extrabold text-warn">
            +{formatChips(winAmount, bigBlind, showBB)}
          </div>
        ) : liveHand && !isFolded && (
          <div className={`text-[11px] font-medium text-ink-2 truncate mt-0.5`}>
            {ts(liveHand.detail)}
          </div>
        )}

        {equity !== null && !oddsInPayout ? (
          <span
            className={`absolute flex items-center gap-0.5 ${
              compact ? "-bottom-[20px] text-xs leading-4" : "-bottom-3 text-[13px] leading-5"
            } ${
              // On phones a bet can come next to it, at the inner edge
              !compact || isViewer
                ? "left-1/2 -translate-x-1/2"
                : mirrored
                  ? "-right-0.5"
                  : "-left-0.5 flex-row-reverse"
            }`}
          >
            {/* A replay has odds at every step: the action goes next to them */}
            {isReplay && action && (!compact || isViewer ? !ownCompact || handTag : seat.betThisStreet === 0) && (
              <span className={`px-1.5 rounded text-[11px] leading-4 font-bold whitespace-nowrap ${actionChipClass(action)}`}>
                {action}
              </span>
            )}
            <Odds
              share={equity}
              className={`${compact && !isViewer ? "min-w-9 px-1" : "min-w-11 px-2"} ${oddsColor}`}
            />
          </span>
        ) : isActing && turnDeadline !== null ? (
          <TurnBar deadline={turnDeadline} totalMs={turnMs} timeBank={usingTimeBank} compact={compact} />
        ) : (
          action &&
          !compact && (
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
        {companion && companionInPanel && (
          <Companion
            id={companion}
            mood={mood}
            boost={boost}
            className={`boost-tight absolute right-0 bottom-0 w-[21px] h-[25px] ${
              mood === "win" || mood === "lose" ? "animate-companion-pop" : ""
            }`}
          />
        )}
        {!(ownCompact && isWinner) && !(companion && companionInPanel) && (
          <span className={`absolute ${compact ? "right-1 bottom-[3px]" : isViewer ? "top-1/2 -translate-y-1/2 -left-3.5" : "-top-[18px] -left-1"}`}>
            <Portrait
              name={seat.displayName}
              avatar={seat.avatarUrl}
              // The ring keeps dark pictures visible on the dark seat
              className={`ring-1 ring-white/45 ${ownCompact ? "w-6 h-6 text-sm" : isViewer ? "w-7 h-7 text-base" : compact ? "w-[17px] h-[17px] text-[10px]" : "w-5 h-5 text-xs"}`}
            />
          </span>
        )}
        {isDealer && (
          <span
            title="Dealer"
            className={`absolute ${
              compact
                ? `top-1/2 -translate-y-1/2 ${mirrored ? "-left-3.5" : "-right-3.5"}`
                : isViewer
                  ? "top-1/2 -translate-y-1/2 -right-3"
                  : "-top-2 -right-2"
            } w-5 h-5 rounded-full bg-chip-ink border border-white text-white text-[11px] font-black flex items-center justify-center`}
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
  chatBubbles = [],
  hideCompanions = false,
  onReactTo,
  onClickEmptySeat,
  onRabbitHunt,
  onStartGame,
  onTogglePause,
  onInvite,
  inviteCopied = false,
  myHoleCards = null,
  isReplay = false,
}: PokerTableProps) {
  const { t, ts } = useLang();
  const speed = table.config.gameSpeed;
  const dealStepMs = pacing("dealCardMs", speed);
  const flopStaggerMs = pacing("flopCardStaggerMs", speed);
  const potFlyMs = pacing("potDistributionMs", speed);
  const { ref: areaRef, size } = useAvailableSize();
  const { open: pickerOpen, setOpen: setPickerOpen, rootRef: pickerRef } = usePopover<HTMLDivElement>();
  const [pickerSeat, setPickerSeat] = useState(0);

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
  // Also what a folded hand would have made with the cards from a rabbit hunt
  const rabbitBoard = [...table.board, ...table.rabbitHuntCards];
  const rabbitHand =
    table.rabbitHuntCards.length > 0 && rabbitBoard.length >= 3 && myHoleCards?.length === 2
      ? evaluateLiveHand([myHoleCards[0], myHoleCards[1]], rabbitBoard)
      : null;
  const handTag = rabbitHand
    ? `RH: ${ts(rabbitHand.detail)}`
    : viewerLiveHand
      ? ts(viewerLiveHand.detail)
      : null;

  // Seat order from the bottom, clockwise. A seated player only sees taken seats, spread
  // evenly around the table; everyone else also sees the free seats they can pick.
  const allSeats = table.seats.map(
    (_, i) => (i + Math.max(0, viewerSeatIdx)) % table.seats.length
  );
  const fixedLayout = computeTableLayout(size.width, size.height, allSeats.length);
  const seatOrder =
    viewerSeatIdx === -1
      ? allSeats
      : allSeats.filter((i) => table.seats[i] !== null);
  const layout =
    seatOrder.length === allSeats.length
      ? fixedLayout
      : computeTableLayout(size.width, size.height, Math.max(2, seatOrder.length));
  const chatPlaces = useChatPlaces(
    layout,
    chatBubbles,
    chatBubbles.map((m) =>
      m.userId === currentUserId
        ? -1
        : seatOrder.findIndex((i) => table.seats[i]?.userId === m.userId)
    ),
    (m) =>
      !hideCompanions &&
      companionId(table.seats.find((s) => s?.userId === m.userId)?.companion) !== null
  );
  const takenOrder = seatOrder.filter((i) => table.seats[i] !== null);
  const { compact, center, seats: positions } = layout;
  const pickerPos = positions[seatOrder.indexOf(pickerSeat)];
  const cards = compact ? CARD_WIDTHS.compact : CARD_WIDTHS.regular;
  // Between the side seats. Wide tables fit the result and buttons on one line.
  const messageWidth =
    layout.mode === "portrait" ? 204 : layout.mode === "landscape" ? 300 : layout.width * 0.6;
  const bb = table.config.bigBlind;
  const rabbitSlots = Math.max(1, 5 - rabbitBoard.length);
  const totalPot = table.pots.reduce((sum, p) => sum + p.amount, 0);
  const isViewerHost = table.hostId === currentUserId;
  const readyPlayersCount = table.seats.filter(
    (s) => s !== null && !s.sittingOut && s.stack > 0
  ).length;

  const turnMs =
    Math.max(1, table.usingTimeBank ? table.config.timeBankSeconds : table.config.turnTimerSeconds) *
    1000;
  const nextHandAt =
    table.street === "showdown" && !table.paused && table.gameStarted && readyPlayersCount >= 2
      ? table.showWindowDeadline
      : null;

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
        name: shortName(table.winners.find((w) => w.seatIndex === seatIndex)!.displayName),
        amount: formatChips(amount, bb, showBB),
      })
    );
    if (lines.length === 2) return lines;
    const first = lines.length === 1 ? lines[0] : t("{n} players win", { n: lines.length });
    return handName ? [first, ts(handName)] : [first];
  })();

  const allIn = isReplay ? getReplayHands(table) : getAllInHands(table);
  const equities = useEquity(allIn, table.board);
  const equityAt = (seatIndex: number) => {
    const i = allIn?.seats.indexOf(seatIndex) ?? -1;
    return i >= 0 && equities ? equities[i] : null;
  };
  const bestEquity = equities ? Math.max(...equities) : 0;

  // Also after a game that stopped, e.g. when a player lost everything. While a
  // showdown is still being revealed there are no winners yet: show nothing.
  const showLobby =
    table.tableStatus !== "inactive" &&
    !table.gameStarted &&
    (table.street === "idle" || (table.street === "showdown" && table.winners.length > 0));

  const result = winnerLines && (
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
  );
  // Upright phones have little room between the board and the viewer's cards: there
  // the result takes the place of the pot, and the buttons stay on one line
  const resultAbove = layout.mode === "portrait" && winnerLines !== null;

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
              ? "inset-x-[7%] top-[8%] bottom-[7%] rounded-[64px]"
              : layout.mode === "landscape"
                ? "inset-x-[5%] top-[12%] bottom-[9%] rounded-[64px]"
                : "inset-x-[6%] top-[9%] bottom-[15%] rounded-full"
          }`}
        />

        {/* Upright phones have no room for this in the top bar */}
        {layout.mode === "portrait" && !isReplay && (
          <div
            style={{ top: `${center.top}%`, width: messageWidth - 8 }}
            className="sm:hidden absolute z-10 left-1/2 -translate-x-1/2 -mt-[114px] text-center text-[11px] leading-[14px] text-ink-2"
          >
            <p className="truncate">{table.config.name}</p>
            <p className="font-mono font-semibold truncate">
              {formatStakesLabel(
                table.config.smallBlind,
                table.config.bigBlind,
                table.config.ante,
                table.config.anteType
              )}
              {table.handNumber > 0 && ` · #${table.handNumber}`}
              {table.spectatorCount > 0 && ` · 👁 ${table.spectatorCount}`}
            </p>
            {table.pendingConfig && (
              <p className="text-[10px] leading-3 text-warn truncate">{t("Stakes changing next hand")}</p>
            )}
          </div>
        )}

        {/* Board: fixed in place. Pot sits above it and messages below, so nothing jumps. */}
        <div
          className="absolute z-[25] -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${center.left}%`, top: `${center.top}%` }}
        >
          {resultAbove && (
            <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2" style={{ maxWidth: messageWidth - 14 }}>
              {result}
            </div>
          )}
          {totalPot > 0 && !resultAbove && (
            <div
              className={`absolute bottom-full left-1/2 -translate-x-1/2 flex items-center whitespace-nowrap mb-1 ${
                // Sideways there is only room for one line
                layout.mode === "landscape" ? "gap-2" : compact ? "flex-col" : "flex-col gap-0.5"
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

          <div className={`relative flex items-center ${compact ? "gap-1" : "gap-2"}`}>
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
            {/* On the empty places the cards will be shown in */}
            {table.canRabbitHunt && table.tableStatus !== "inactive" && (
              <button
                type="button"
                onClick={onRabbitHunt}
                title="Rabbit Hunt"
                aria-label="Rabbit Hunt"
                style={{
                  width: rabbitSlots * cards.md + (rabbitSlots - 1) * (compact ? 4 : 8),
                }}
                className="absolute inset-y-0 right-0 flex items-center justify-center gap-1 rounded-lg bg-well hover:bg-well-2 border border-dashed border-line text-xs font-semibold text-ink cursor-pointer"
              >
                <Rabbit className="w-4 h-4" />
                {rabbitSlots > 1 && "Rabbit"}
              </button>
            )}
          </div>

          <div
            style={{ width: messageWidth }}
            className={`absolute top-full left-1/2 -translate-x-1/2 ${
              layout.mode === "landscape" ? "mt-1 gap-1" : "mt-2 gap-1.5"
            } flex ${layout.mode === "regular" ? "" : "flex-wrap"} items-center justify-center`}
          >
            {!resultAbove && result}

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

              {showLobby && compact && isViewerHost && onInvite && (
                <button
                  type="button"
                  onClick={onInvite}
                  aria-label={t("Copy invite link")}
                  title={t("Copy invite link")}
                  className="w-11 h-11 rounded-full bg-chip hover:bg-chip-2 text-chip-ink flex items-center justify-center cursor-pointer"
                >
                  {inviteCopied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
                </button>
              )}

              {(table.endAfterHand || table.pauseAfterHand) && (
                <span className="px-2 py-1 rounded-lg bg-well border border-warn/35 text-xs font-semibold text-warn whitespace-nowrap">
                  {table.endAfterHand
                    ? t("Table ends after this hand")
                    : t("Pausing after this hand")}
                </span>
              )}

              {compact && isViewerHost && table.gameStarted && table.paused && (
                <button
                  type="button"
                  onClick={() => onTogglePause(false)}
                  className="min-h-9 flex items-center gap-1 px-3.5 rounded-full bg-key hover:bg-key-2 text-on-key text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  {t("Resume")}
                </button>
              )}
              {table.gameStarted && table.paused && !(compact && isViewerHost) && (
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

              {nextHandAt !== null && compact && isViewerHost && (
                <button
                  type="button"
                  onClick={onStartGame}
                  className="min-h-9 flex items-center gap-1.5 px-3.5 rounded-full bg-key hover:bg-key-2 text-on-key text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  {t("Deal Now")}
                  <span className="min-w-[2.5ch] tabular-nums font-medium opacity-80"><SecondsLeft deadline={nextHandAt} text={(n) => `${n}s`} /></span>
                </button>
              )}
              {nextHandAt !== null && !(compact && isViewerHost) && (
                <div className={`flex items-center ${compact ? "gap-1.5 px-1.5" : "gap-2 px-2.5"} ${layout.mode === "landscape" ? "py-0" : "py-1"} rounded-lg bg-well border border-line text-xs text-ink`}>
                  <span className="tabular-nums whitespace-nowrap">
                      <SecondsLeft
                        deadline={nextHandAt}
                        text={(n) => t(compact ? "Next in {n}s" : "Next hand in {n}s", { n })}
                      />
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
              className="absolute left-0 top-0 z-30 pointer-events-none animate-chip-fly"
              style={
                {
                  "--from": onTable({ left: 50, top: 46 }, layout),
                  "--to": onTable(wp, layout),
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
          const chat = seat ? chatBubbles.find((m) => m.userId === seat.userId) : undefined;
          const canSit =
            table.tableStatus !== "inactive" && viewerSeatIdx === -1 && seat === null;

          return (
            <div key={seatIdx}>
              <BetPill
                key={table.handNumber}
                amount={seat?.betThisStreet ?? 0}
                position={getBetPosition(
                  pos,
                  isViewer,
                  Boolean(seat?.visibleCards?.some(Boolean)),
                  !hideCompanions && companionId(seat?.companion) !== null,
                  layout
                )}
                pot={onTable(center, layout, 0, -60)}
                compact={compact}
                tight={layout.mode === "landscape"}
                label={(amount) => formatChips(amount, bb, showBB)}
              />
              <div
                style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
                // Glides to its new place when somebody joins or leaves
                className={`absolute -translate-x-1/2 -translate-y-1/2 ${chat ? "z-[35]" : "z-20"} transition-[left,top] duration-500 motion-reduce:transition-none`}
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
                  isReplay={isReplay}
                  isFavourite={equityAt(seatIdx) === bestEquity}
                  turnDeadline={table.actingSeat === seatIdx ? table.turnDeadline : null}
                  turnMs={turnMs}
                  usingTimeBank={table.usingTimeBank}
                  bigBlind={bb}
                  showBB={showBB}
                  fourColorDeck={fourColorDeck}
                  liveHand={isViewer ? viewerLiveHand : null}
                  handTag={isViewer ? handTag : null}
                  mirrored={compact && isMirrored(pos)}
                  dealOffset={{
                    x: Math.round((50 - pos.left) * (compact ? 2.4 : 4.2)),
                    y: Math.round((50 - pos.top) * (compact ? 2.6 : 3.2)),
                  }}
                  dealSeatOrder={takenOrder.indexOf(seatIdx)}
                  reaction={reactions
                    .filter((r) => r.seatIndex === seatIdx && r.targetSeatIndex === undefined)
                    .slice(-1)[0]}
                  chat={chat}
                  chatAt={chat && chatPlaces.get(chat.id)?.place}
                  mood={seat && !hideCompanions ? companionMood(table, seat) : null}
                  boost={seat ? companionBoost(table, seat) : 1}
                  pos={pos}
                  onClickEmpty={canSit ? () => onClickEmptySeat(seatIdx) : null}
                  heroCards={isViewer ? myHoleCards : null}
                  dealStepMs={dealStepMs}
                  dealSeatCount={Math.max(1, table.seats.filter((x) => x !== null).length)}
                />
                {onReactTo && seat && !isViewer && (
                  <button
                    type="button"
                    aria-label={t("React to {name}", { name: seat.displayName })}
                    onClick={() => {
                      setPickerSeat(seatIdx);
                      setPickerOpen(true);
                    }}
                    className="absolute inset-0 z-30 rounded-lg cursor-pointer"
                  />
                )}
              </div>
            </div>
          );
        })}

        {reactions.map((r) => {
          if (r.targetSeatIndex === undefined) return null;
          const from = positions[seatOrder.indexOf(r.seatIndex)];
          const to = positions[seatOrder.indexOf(r.targetSeatIndex)];
          if (!from || !to) return null;
          // Beside the viewer's own cards, never over them
          const beside =
            r.targetSeatIndex === viewerSeatIdx ? { x: compact ? -84 : -108, y: -20 } : { x: 0, y: compact ? -28 : -44 };
          return (
            <div
              key={r.id}
              style={
                {
                  "--from": onTable(from, layout),
                  "--to": onTable(to, layout, beside.x, beside.y),
                } as CSSProperties
              }
              className="absolute left-0 top-0 z-40 w-11 h-11 rounded-full bg-white flex items-center justify-center text-[28px] leading-none animate-reaction-throw pointer-events-none"
            >
              {r.emoji}
            </div>
          );
        })}

        {pickerOpen && onReactTo && pickerPos && table.seats[pickerSeat] && (
          <div
            ref={pickerRef}
            style={{
              // Next to the player, but always inside the table
              left: Math.min(layout.width - 112, Math.max(112, (pickerPos.left / 100) * layout.width)),
              ...(pickerPos.top < 50
                ? { top: `calc(${pickerPos.top}% + 48px)` }
                : { bottom: `calc(${100 - pickerPos.top}% + 48px)` }),
            }}
            className="absolute z-50 -translate-x-1/2 w-[216px] rounded-2xl paper p-2"
          >
            <p className="px-1 pb-1.5 text-xs font-semibold text-ink-2 truncate">
              {t("React to {name}", { name: table.seats[pickerSeat].displayName })}
            </p>
            <ReactionGrid
              onPick={(emoji) => {
                setPickerOpen(false);
                onReactTo(pickerSeat, emoji);
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

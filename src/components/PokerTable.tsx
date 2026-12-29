import { useEffect, useRef, useState } from "react";
import { Rabbit, Eye, Play, Pause } from "lucide-react";
import type {
  Card,
  EmojiReaction,
  PublicSeatState,
  PublicTableState,
} from "../../shared/types.ts";
import { evaluateLiveHand, type LiveHandStrength } from "../../shared/evaluator.ts";
import { formatChips, HAND_TIER_BADGE_CLASSES } from "../lib/format.ts";
import { PlayingCard } from "./PlayingCard.tsx";
import { nextHandDelaySeconds, pacing } from "../../shared/pacing.ts";

const BOARD_SLOT_CLASS =
  "w-[clamp(44px,12.5vw,72px)] h-[calc(clamp(44px,12.5vw,72px)*1.4)] rounded-lg";

interface PokerTableProps {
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

type BetSide = "top" | "bottom" | "left" | "right";

interface SeatAnchor {
  left: number;
  top: number;
  betSide: BetSide;
}

function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 767px)").matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return isMobile;
}

function getDesktopSeatPositions(maxSeats: number): SeatAnchor[] {
  const positions: SeatAnchor[] = [];
  for (let i = 0; i < maxSeats; i++) {
    const angle = Math.PI / 2 + (i / maxSeats) * Math.PI * 2;
    const rx = 44;
    const ry = 41;
    const left = 50 + rx * Math.cos(angle);
    const top = 50 + ry * Math.sin(angle);
    const betSide: BetSide = top > 55 ? "top" : "bottom";
    positions.push({ left, top, betSide });
  }
  return positions;
}

const PORTRAIT_PRESETS: Record<number, SeatAnchor[]> = {
  2: [
    { left: 50, top: 79, betSide: "top" },
    { left: 50, top: 13, betSide: "bottom" },
  ],
  3: [
    { left: 50, top: 79, betSide: "top" },
    { left: 16, top: 27, betSide: "right" },
    { left: 84, top: 27, betSide: "left" },
  ],
  4: [
    { left: 50, top: 79, betSide: "top" },
    { left: 15, top: 50, betSide: "right" },
    { left: 50, top: 13, betSide: "bottom" },
    { left: 85, top: 50, betSide: "left" },
  ],
  5: [
    { left: 50, top: 79, betSide: "top" },
    { left: 15, top: 61, betSide: "right" },
    { left: 24, top: 15, betSide: "bottom" },
    { left: 76, top: 15, betSide: "bottom" },
    { left: 85, top: 61, betSide: "left" },
  ],
  6: [
    { left: 50, top: 79, betSide: "top" },
    { left: 15, top: 64, betSide: "right" },
    { left: 15, top: 29, betSide: "right" },
    { left: 50, top: 13, betSide: "bottom" },
    { left: 85, top: 29, betSide: "left" },
    { left: 85, top: 64, betSide: "left" },
  ],
  7: [
    { left: 50, top: 79, betSide: "top" },
    { left: 15, top: 65, betSide: "right" },
    { left: 15, top: 34, betSide: "right" },
    { left: 32, top: 13, betSide: "bottom" },
    { left: 68, top: 13, betSide: "bottom" },
    { left: 85, top: 34, betSide: "left" },
    { left: 85, top: 65, betSide: "left" },
  ],
  8: [
    { left: 50, top: 79, betSide: "top" },
    { left: 15, top: 68, betSide: "right" },
    { left: 14, top: 43, betSide: "right" },
    { left: 22, top: 17, betSide: "bottom" },
    { left: 50, top: 13, betSide: "bottom" },
    { left: 78, top: 17, betSide: "bottom" },
    { left: 86, top: 43, betSide: "left" },
    { left: 85, top: 68, betSide: "left" },
  ],
  9: [
    { left: 50, top: 79, betSide: "top" },
    { left: 15, top: 69, betSide: "right" },
    { left: 14, top: 46, betSide: "right" },
    { left: 16, top: 23, betSide: "right" },
    { left: 37, top: 13, betSide: "bottom" },
    { left: 63, top: 13, betSide: "bottom" },
    { left: 84, top: 23, betSide: "left" },
    { left: 86, top: 46, betSide: "left" },
    { left: 85, top: 69, betSide: "left" },
  ],
  10: [
    { left: 50, top: 79, betSide: "top" },
    { left: 15, top: 69, betSide: "right" },
    { left: 14, top: 48, betSide: "right" },
    { left: 15, top: 26, betSide: "right" },
    { left: 30, top: 13, betSide: "bottom" },
    { left: 50, top: 12, betSide: "bottom" },
    { left: 70, top: 13, betSide: "bottom" },
    { left: 85, top: 26, betSide: "left" },
    { left: 86, top: 48, betSide: "left" },
    { left: 85, top: 69, betSide: "left" },
  ],
};

function getPortraitSeatPositions(maxSeats: number): SeatAnchor[] {
  return PORTRAIT_PRESETS[maxSeats] ?? PORTRAIT_PRESETS[9];
}

function SeatCard({
  seat,
  seatIndex,
  handNumber,
  isMobile,
  isViewer,
  isDealer,
  isSB,
  isBB,
  isActing,
  winAmount,
  isHost,
  turnProgress,
  usingTimeBank,
  bigBlind,
  showBB,
  fourColorDeck,
  liveHand,
  dealOffset,
  dealSeatOrder = 0,
  reaction,
  canClickEmpty,
  onClickEmpty,
  heroCards,
  actionBubble,
  dealStepMs,
  dealSeatCount,
}: {
  seat: PublicSeatState | null;
  seatIndex: number;
  handNumber: number;
  isMobile: boolean;
  isViewer: boolean;
  isDealer: boolean;
  isSB: boolean;
  isBB: boolean;
  isActing: boolean;
  winAmount: number | null;
  isHost: boolean;
  turnProgress: number | null;
  usingTimeBank: boolean;
  bigBlind: number;
  showBB: boolean;
  fourColorDeck: boolean;
  liveHand?: LiveHandStrength | null;
  dealOffset?: { x: number; y: number };
  dealSeatOrder?: number;
  reaction?: EmojiReaction;
  canClickEmpty: boolean;
  onClickEmpty: () => void;
  heroCards: Card[] | null;
  actionBubble: string | null;
  dealStepMs: number;
  dealSeatCount: number;
}) {
  if (!seat) {
    return (
      <button
        type="button"
        disabled={!canClickEmpty}
        onClick={onClickEmpty}
        className={`group flex flex-col items-center justify-center rounded-xl border border-dashed transition ${
          isMobile ? "w-[68px] h-9" : "w-24 sm:w-28 h-14 sm:h-16"
        } ${
          canClickEmpty
            ? "border-slate-500/70 bg-slate-900/70 hover:border-emerald-400 hover:bg-emerald-950/50 cursor-pointer"
            : "border-slate-800/60 bg-slate-950/35 opacity-45 cursor-default"
        }`}
      >
        <span className="text-[10px] sm:text-[11px] font-medium text-slate-300 group-hover:text-emerald-300">
          {canClickEmpty ? "+ Sit" : `S${seatIndex + 1}`}
        </span>
      </button>
    );
  }

  const isFolded = seat.status === "folded";
  const isWinner = winAmount !== null && winAmount > 0;
  const ringColor = usingTimeBank ? "#f59e0b" : "#10b981";
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const dashOffset =
    turnProgress !== null ? circumference * (1 - Math.max(0, Math.min(1, turnProgress))) : 0;
  const compactMobile = isMobile && !isViewer;
  const ownFoldedCards = isViewer && isFolded ? heroCards : null;
  const anyShown = Boolean(seat.visibleCards?.some(Boolean));
  const shownFolded = isFolded && !isViewer && anyShown;
  const showHoleCards =
    (seat.holeCardsCount > 0 && !isFolded) || ownFoldedCards !== null || shownFolded;
  const holeCount = ownFoldedCards ? 2 : shownFolded ? (seat.visibleCards?.length ?? 2) : seat.holeCardsCount;

  return (
    <div className="relative flex flex-col items-center select-none">
      {/* Floating Emoji Reaction */}
      {reaction && (
        <div
          key={reaction.id}
          className="absolute -top-8 z-30 animate-reaction-float text-xl sm:text-2xl drop-shadow-lg pointer-events-none"
        >
          {reaction.emoji}
        </div>
      )}

      {/* Floating Win Payout Badge */}
      {isWinner && (
        <div className="absolute -top-6 z-30 px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] sm:text-[11px] font-extrabold font-mono shadow-lg animate-payout-float pointer-events-none whitespace-nowrap">
          +{formatChips(winAmount, bigBlind, showBB)}
        </div>
      )}

      {/* Transient action bubble ("Call 200", "Fold"...) */}
      {actionBubble && (
        <div
          key={actionBubble}
          className="absolute -top-5 z-40 px-2 py-0.5 rounded-full bg-sky-500 text-white text-[10px] sm:text-[11px] font-bold shadow-lg animate-badge-pop pointer-events-none whitespace-nowrap"
        >
          {actionBubble}
        </div>
      )}

      {/* Hole Cards (stable keys so faceDown -> faceUp triggers smooth 3D flip) */}
      {showHoleCards && (
        <div className="flex -space-x-2 sm:-space-x-3 mb-0.5 sm:mb-1 z-10">
          {Array.from({ length: holeCount }).map((_, idx) => {
            const serverCard = seat.visibleCards?.[idx] ?? null;
            const card = ownFoldedCards ? (ownFoldedCards[idx] ?? null) : serverCard;
            const isFaceDown = !card;
            const dimmed = ownFoldedCards !== null && !serverCard;
            return (
              <div
                key={`${handNumber}-${seatIndex}-${idx}`}
                className={dimmed ? "opacity-55 grayscale-[35%]" : undefined}
              >
                <PlayingCard
                  card={card}
                  faceDown={isFaceDown}
                  fourColor={fourColorDeck}
                  size={isViewer ? "hero" : "xs"}
                  dealOffset={{
                    x: dealOffset?.x ?? 0,
                    y: dealOffset?.y ?? -24,
                    rotate: idx === 0 ? -8 : 8,
                  }}
                  delayMs={(idx * dealSeatCount + dealSeatOrder) * dealStepMs}
                  flipOnMount={(isViewer && !isFaceDown) || shownFolded || (isViewer && isFolded && Boolean(serverCard))}
                  highlight={isWinner && !isFaceDown}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Seat Plate */}
      <div
        className={`relative rounded-xl border backdrop-blur-md transition-all duration-200 ${
          compactMobile
            ? "w-[78px] px-1.5 py-1"
            : isMobile
              ? "min-w-[116px] max-w-[168px] px-2.5 py-1"
              : "min-w-[116px] max-w-[175px] px-2.5 py-1.5"
        } ${
          isWinner
            ? "bg-amber-950/90 border-amber-400 animate-winner-pulse"
            : isActing
              ? "bg-slate-900/95 border-emerald-300 ring-2 ring-emerald-400/60 animate-turn-glow"
              : isViewer
                ? "bg-slate-900/95 border-sky-500/60"
                : "bg-slate-900/90 border-slate-700/80"
        } ${isFolded || seat.sittingOut ? "opacity-55" : ""}`}
      >
        <div className={`flex items-center ${compactMobile ? "gap-1.5" : "gap-2"}`}>
          {/* Avatar + Circular Turn Timer */}
          <div
            className={`relative shrink-0 flex items-center justify-center ${
              compactMobile ? "w-6 h-6" : "w-8 h-8"
            }`}
          >
            {isActing && turnProgress !== null && (
              <svg
                className="absolute -inset-1.5 w-[calc(100%+12px)] h-[calc(100%+12px)] -rotate-90 pointer-events-none"
                viewBox="0 0 52 52"
              >
                <circle
                  cx="26"
                  cy="26"
                  r={radius}
                  fill="none"
                  stroke="rgba(148,163,184,0.2)"
                  strokeWidth="3.5"
                />
                <circle
                  cx="26"
                  cy="26"
                  r={radius}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                />
              </svg>
            )}
            <div
              className={`w-full h-full rounded-full bg-slate-800 border border-slate-600 flex items-center justify-center font-bold text-slate-200 overflow-hidden ${
                compactMobile ? "text-[10px]" : "text-xs"
              }`}
            >
              {seat.avatarUrl ? (
                <img src={seat.avatarUrl} alt={seat.displayName} className="w-full h-full object-cover" />
              ) : (
                seat.displayName.slice(0, 2).toUpperCase()
              )}
            </div>
            {!seat.isConnected && (
              <span
                title="Disconnected"
                className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-rose-500 border border-slate-950"
              />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-0.5">
              <span
                className={`font-semibold text-white truncate ${
                  compactMobile ? "text-[10px] max-w-[46px]" : "text-xs max-w-[74px]"
                }`}
              >
                {seat.displayName}
              </span>
              {isHost && !compactMobile && (
                <span className="text-[9px] px-1 rounded bg-amber-500/20 text-amber-300 font-semibold">
                  H
                </span>
              )}
            </div>
            <div
              className={`font-mono font-bold text-emerald-300 leading-tight flex items-center gap-1 min-w-0 ${
                compactMobile ? "text-[10px]" : "text-xs"
              }`}
            >
              <span className={compactMobile ? "truncate max-w-[46px]" : ""}>
                {formatChips(seat.stack, bigBlind, showBB)}
              </span>
              {(seat.pendingRebuyChips ?? 0) > 0 && (
                <span
                  title={`+${seat.pendingRebuyChips} queued for next hand`}
                  className="px-1 rounded bg-amber-500/20 text-amber-300 text-[9px] font-semibold"
                >
                  +{formatChips(seat.pendingRebuyChips!, bigBlind, showBB)}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Status / Action Badge */}
        {(seat.sittingOut || seat.status === "all_in" || seat.lastActionLabel || isFolded) && (
          <div className="mt-0.5 flex items-center justify-between gap-1 text-[9px] sm:text-[10px] leading-tight">
            {seat.sittingOut ? (
              <span className="px-1 rounded bg-slate-800 text-slate-300">Away</span>
            ) : isFolded ? (
              <span className="px-1 rounded bg-slate-700/80 text-slate-200 font-semibold">
                {anyShown ? "Folded - Shown" : "Folded"}
              </span>
            ) : seat.status === "all_in" ? (
              <span className="px-1 rounded bg-rose-500/20 text-rose-300 font-bold animate-badge-pop">
                ALL-IN
              </span>
            ) : (
              <span
                key={seat.lastActionLabel}
                className="text-slate-300 truncate animate-badge-pop"
              >
                {seat.lastActionLabel}
              </span>
            )}
            {seat.timeBankRemaining > 0 && isActing && usingTimeBank && (
              <span className="text-amber-300 font-mono">TB</span>
            )}
          </div>
        )}

        {isViewer && liveHand && !isFolded && (
          <div className="mt-1 flex justify-center">
            <span
              className={`max-w-full truncate px-1.5 py-0.5 rounded-md border text-[9px] sm:text-[10px] font-semibold leading-tight ${
                HAND_TIER_BADGE_CLASSES[liveHand.tier]
              }`}
              title={liveHand.detail}
            >
              {liveHand.detail}
            </span>
          </div>
        )}

        {/* Dealer / Blinds Markers */}
        <div className="absolute -top-1.5 -right-1.5 flex gap-0.5">
          {isDealer && (
            <span className="w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-amber-400 text-slate-950 text-[9px] sm:text-[10px] font-black flex items-center justify-center shadow border border-amber-200">
              D
            </span>
          )}
          {isSB && !isDealer && (
            <span className="px-1 h-4 sm:h-5 rounded-full bg-sky-500 text-slate-950 text-[8px] sm:text-[9px] font-extrabold flex items-center justify-center shadow">
              SB
            </span>
          )}
          {isBB && (
            <span className="px-1 h-4 sm:h-5 rounded-full bg-indigo-500 text-white text-[8px] sm:text-[9px] font-extrabold flex items-center justify-center shadow">
              BB
            </span>
          )}
        </div>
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
}: PokerTableProps) {
  const [now, setNow] = useState(() => Date.now());
  const speed = table.config.gameSpeed;
  const dealStepMs = pacing("dealCardMs", speed);
  const flopStaggerMs = pacing("flopCardStaggerMs", speed);
  const potFlyMs = pacing("potDistributionMs", speed);
  const [bubbles, setBubbles] = useState<Record<number, string>>({});
  const prevLabelsRef = useRef<{ hand: number; labels: Record<number, string> }>({
    hand: -1,
    labels: {},
  });
  const isMobile = useIsMobile();

  // Show each newly displayed player action as a bubble for a while
  useEffect(() => {
    const prev = prevLabelsRef.current;
    const sameHand = prev.hand === table.handNumber;
    const nextLabels: Record<number, string> = {};
    const duration = pacing("actionBubbleMs", speed);
    table.seats.forEach((seat, idx) => {
      const label = seat?.lastActionLabel ?? "";
      if (label) nextLabels[idx] = label;
      if (sameHand && label && prev.labels[idx] !== label) {
        setBubbles((b) => ({ ...b, [idx]: label }));
        window.setTimeout(() => {
            setBubbles((b) => {
              if (b[idx] !== label) return b;
              const { [idx]: _removed, ...rest } = b;
              return rest;
            });
          }, duration);
      }
    });
    prevLabelsRef.current = { hand: table.handNumber, labels: nextLabels };
  }, [table.seats, table.handNumber, speed]);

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
  const rotationOffset = viewerSeatIdx >= 0 ? viewerSeatIdx : 0;
  const positions = isMobile
    ? getPortraitSeatPositions(table.config.maxSeats)
    : getDesktopSeatPositions(table.config.maxSeats);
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
    const remainingMs = Math.max(0, table.showWindowDeadline - now);
    const totalMs = nextHandDelaySeconds(table.config, table.showdownRevealMs === 0) * 1000;
    return {
      seconds: Math.max(1, Math.ceil(remainingMs / 1000)),
      progress: Math.max(0, Math.min(1, remainingMs / totalMs)),
    };
  })();

  const winnerPayouts = new Map<number, number>();
  for (const w of table.winners) {
    winnerPayouts.set(w.seatIndex, (winnerPayouts.get(w.seatIndex) ?? 0) + w.amount);
  }

  return (
    <div
      className={
        isMobile
          ? "relative w-full max-w-[430px] h-full min-h-[250px] mx-auto flex items-center justify-center my-0.5"
          : "relative w-full max-w-5xl mx-auto aspect-[16/10] min-h-[460px] flex items-center justify-center my-2 px-10"
      }
    >
      {/* Outer Rail (Portrait Stadium on mobile, Horizontal Oval on desktop) */}
      <div
        className={
          isMobile
            ? "table-rail relative w-[76%] h-[76%] rounded-[120px] p-2 border border-slate-700/60"
            : "table-rail relative w-[88%] h-[74%] rounded-[999px] p-5 border border-slate-700/60"
        }
      >
        {/* Inner Felt */}
        <div
          className={`felt-surface relative w-full h-full border-2 border-emerald-900/70 flex flex-col items-center justify-center px-1.5 sm:px-2 ${
            isMobile ? "rounded-[112px]" : "rounded-[999px]"
          }`}
        >
          {/* Center Table Watermark */}
          <div
            className={`pointer-events-none select-none text-center opacity-20 mb-1 ${
              isMobile && (totalPot > 0 || table.winners.length > 0 || !table.gameStarted)
                ? "hidden"
                : ""
            }`}
          >
            <span className="text-[10px] sm:text-sm font-bold tracking-[0.22em] uppercase text-emerald-100">
              PokerLounge
            </span>
          </div>

          {/* Pot Display */}
          {totalPot > 0 && (
            <div className="mb-1 sm:mb-3 flex flex-wrap items-center justify-center gap-1 z-10">
              <div
                key={totalPot}
                className="px-2 sm:px-3 py-0.5 sm:py-1 rounded-full bg-slate-950/75 border border-amber-500/40 text-[10px] sm:text-sm font-mono font-bold text-amber-300 shadow animate-pot-pop"
              >
                Pot: {formatChips(totalPot, bb, showBB)}
              </div>
              {table.pots.length > 1 &&
                table.pots.map((slice, idx) => (
                  <div
                    key={idx}
                    className="px-1.5 sm:px-2 py-0.5 rounded-full bg-slate-950/60 border border-slate-700 text-[9px] sm:text-[11px] font-mono text-slate-300"
                  >
                    {idx === 0 ? "Main" : `Side ${idx}`}: {formatChips(slice.amount, bb, showBB)}
                  </div>
                ))}
            </div>
          )}

          {/* Community Board + Rabbit Hunt */}
          <div className="flex items-center gap-1 sm:gap-2.5 z-10 min-h-[calc(clamp(44px,12.5vw,72px)*1.4)]">
            {table.board.map((card, idx) => (
              <PlayingCard
                key={`${table.handNumber}-board-${idx}`}
                card={card}
                fourColor={fourColorDeck}
                size="md"
                flipOnMount
                dealOffset={{ x: -24, y: -32, rotate: -6 }}
                delayMs={idx < 3 ? idx * flopStaggerMs : 0}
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
                dealOffset={{ x: -20, y: -28, rotate: -5 }}
                delayMs={idx * 110}
              />
            ))}
            {Array.from({
              length: Math.max(
                0,
                5 - table.board.length - table.rabbitHuntCards.length
              ),
            }).map((_, idx) => (
              <div
                key={`empty-${idx}`}
                className={`${BOARD_SLOT_CLASS} border border-emerald-400/15 bg-black/15`}
              />
            ))}
          </div>

          {/* Burn cards revealed after the hand ends */}
          {table.burnCards.length > 0 && (
            <div className="mt-1 flex items-center justify-center gap-1 z-10 animate-badge-pop">
              <span className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wide text-amber-300/90">
                🔥 Burn
              </span>
              {table.burnCards.map((card, idx) => (
                <PlayingCard
                  key={`${table.handNumber}-burn-${idx}`}
                  card={card}
                  fourColor={fourColorDeck}
                  size="xs"
                  ghost
                  flipOnMount
                  dealOffset={{ x: 0, y: -12, rotate: 0 }}
                  delayMs={idx * 140}
                />
              ))}
            </div>
          )}

          {/* Start Game / Paused / Winner / Rabbit Hunt Overlay */}
          <div className="mt-1.5 sm:mt-2 flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 z-10 max-w-full">
            {!table.gameStarted && (
              <div className="flex flex-col sm:flex-row items-center gap-1 sm:gap-2.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-2xl bg-slate-950/85 border border-slate-700/80 shadow-xl animate-badge-pop text-center">
                <span className="text-[10px] sm:text-xs text-slate-300">
                  {readyPlayersCount < 2
                    ? `Waiting (${readyPlayersCount}/2 ready)`
                    : `${readyPlayersCount} players ready`}
                </span>
                {isViewerHost ? (
                  <button
                    type="button"
                    disabled={readyPlayersCount < 2}
                    onClick={onStartGame}
                    className="flex items-center gap-1 px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-[11px] sm:text-xs font-bold shadow cursor-pointer transition"
                  >
                    <Play className="w-3 h-3" />
                    Start Game
                  </button>
                ) : (
                  <span className="text-[10px] sm:text-[11px] font-medium text-amber-300">
                    Waiting for host...
                  </span>
                )}
              </div>
            )}

            {table.gameStarted && table.paused && (
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-[11px] sm:text-xs font-semibold text-amber-200 animate-badge-pop">
                <Pause className="w-3 h-3" />
                <span>Paused</span>
                {isViewerHost && (
                  <button
                    type="button"
                    onClick={() => onTogglePause(false)}
                    className="ml-1 px-2 py-0.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer"
                  >
                    Resume
                  </button>
                )}
              </div>
            )}

            {table.winners.length > 0 && (
              <div className="max-w-[95%] line-clamp-2 px-2.5 py-0.5 sm:py-1 rounded-xl sm:rounded-full bg-amber-500/20 border border-amber-400/50 text-[10px] sm:text-xs text-amber-200 font-medium animate-badge-pop text-center">
                {table.winners
                  .map(
                    (w) =>
                      `${w.displayName} +${formatChips(w.amount, bb, showBB)}${
                        w.handName ? ` (${w.handName})` : ""
                      }`
                  )
                  .join(" • ")}
              </div>
            )}

            {table.canRabbitHunt && (
              <button
                type="button"
                onClick={onRabbitHunt}
                className="flex items-center gap-1 px-2.5 py-0.5 sm:py-1 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-amber-400/60 text-[10px] sm:text-xs font-semibold text-amber-300 shadow cursor-pointer transition animate-badge-pop"
              >
                <Rabbit className="w-3 h-3" />
                Rabbit Hunt
              </button>
            )}

            {nextHandCountdown && (
              <div className="flex items-center gap-2 px-2.5 sm:px-3 py-1 rounded-full bg-slate-950/90 border border-emerald-500/40 text-[10px] sm:text-xs text-slate-200 shadow-lg animate-badge-pop">
                <div className="flex flex-col gap-0.5 min-w-[84px] sm:min-w-[92px]">
                  <span className="font-medium text-emerald-300 text-center">
                    Next hand in {nextHandCountdown.seconds}s
                  </span>
                  <div className="w-full h-1 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-150"
                      style={{ width: `${nextHandCountdown.progress * 100}%` }}
                    />
                  </div>
                </div>
                {isViewerHost && (
                  <button
                    type="button"
                    onClick={onStartGame}
                    className="px-2 py-0.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer"
                  >
                    Deal Now
                  </button>
                )}
              </div>
            )}

            {table.spectatorCount > 0 && (
              <span className="hidden sm:flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-950/50 text-[10px] text-slate-300">
                <Eye className="w-3 h-3" /> {table.spectatorCount}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Pot chips flying to the winner(s) */}
      {table.winners.map((w) => {
          const dIdx = (w.seatIndex - rotationOffset + table.config.maxSeats) % table.config.maxSeats;
          const wp = positions[dIdx];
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
                } as React.CSSProperties
              }
            >
              <div className="flex -space-x-1.5">
                <span className="w-4 h-4 rounded-full bg-amber-400 border-2 border-amber-200 shadow" />
                <span className="w-4 h-4 rounded-full bg-rose-500 border-2 border-rose-200 shadow" />
                <span className="w-4 h-4 rounded-full bg-sky-400 border-2 border-sky-200 shadow" />
              </div>
            </div>
          );
        })}

      {/* Seats Positioned Around the Table */}
      {table.seats.map((seat, seatIdx) => {
        const displayPosIdx =
          (seatIdx - rotationOffset + table.config.maxSeats) %
          table.config.maxSeats;
        const pos = positions[displayPosIdx];
        const latestReaction = reactions
          .filter((r) => r.seatIndex === seatIdx)
          .slice(-1)[0];

        const betChipPositionClass = (() => {
          if (isMobile) {
            switch (pos.betSide) {
              case "bottom":
                return "top-full mt-1 left-1/2 -translate-x-1/2";
              case "right":
                return "top-full mt-0.5 left-0";
              case "left":
                return "top-full mt-0.5 right-0";
              case "top":
              default:
                return "bottom-full mb-1 left-1/2 -translate-x-1/2";
            }
          }
          switch (pos.betSide) {
            case "bottom":
              return "top-full mt-1 left-1/2 -translate-x-1/2";
            case "right":
              return "left-full ml-1.5 top-1/2 -translate-y-1/2";
            case "left":
              return "right-full mr-1.5 top-1/2 -translate-y-1/2";
            case "top":
            default:
              return "bottom-full mb-1 left-1/2 -translate-x-1/2";
          }
        })();

        return (
          <div
            key={seatIdx}
            style={{
              left: `${pos.left}%`,
              top: `${pos.top}%`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
          >
            {/* Current Street Bet Pill anchored inward toward the felt */}
            {seat && seat.betThisStreet > 0 && (
              <div
                key={`${table.handNumber}-${seatIdx}-${seat.betThisStreet}`}
                className={`absolute ${betChipPositionClass} z-30 pointer-events-none animate-chip-toss`}
              >
                <span className="px-2 py-0.5 rounded-full bg-slate-950/90 border border-amber-400/50 text-[10px] sm:text-[11px] font-mono font-bold text-amber-300 shadow whitespace-nowrap">
                  {formatChips(seat.betThisStreet, bb, showBB)}
                </span>
              </div>
            )}

            <SeatCard
              seat={seat}
              seatIndex={seatIdx}
              handNumber={table.handNumber}
              isMobile={isMobile}
              isViewer={seat?.userId === currentUserId}
              isDealer={table.dealerSeat === seatIdx}
              isSB={table.sbSeat === seatIdx}
              isBB={table.bbSeat === seatIdx}
              isActing={table.actingSeat === seatIdx}
              winAmount={winnerPayouts.get(seatIdx) ?? null}
              isHost={seat?.userId === table.hostId}
              turnProgress={table.actingSeat === seatIdx ? turnProgress : null}
              usingTimeBank={table.usingTimeBank}
              bigBlind={bb}
              showBB={showBB}
              fourColorDeck={fourColorDeck}
              liveHand={seat?.userId === currentUserId ? viewerLiveHand : null}
              dealOffset={{
                x: Math.round((50 - pos.left) * (isMobile ? 2.4 : 4.2)),
                y: Math.round((50 - pos.top) * (isMobile ? 2.6 : 3.2)),
              }}
              dealSeatOrder={displayPosIdx}
              reaction={latestReaction}
              canClickEmpty={
                table.tableStatus !== "inactive" && viewerSeatIdx === -1 && seat === null
              }
              onClickEmpty={() => onClickEmptySeat(seatIdx)}
              heroCards={seat?.userId === currentUserId ? myHoleCards : null}
              actionBubble={bubbles[seatIdx] ?? null}
              dealStepMs={dealStepMs}
              dealSeatCount={Math.max(1, table.seats.filter((x) => x !== null).length)}
            />
          </div>
        );
      })}
    </div>
  );
}

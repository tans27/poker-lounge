import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Rabbit, Eye, Play, Pause } from "lucide-react";
import type {
  Card,
  EmojiReaction,
  PublicSeatState,
  PublicTableState,
} from "../../shared/types.ts";
import { evaluateLiveHand, type LiveHandStrength } from "../../shared/evaluator.ts";
import { formatChips } from "../lib/format.ts";
import {
  CARD_WIDTHS,
  computeTableLayout,
  type SeatAnchor,
  type TableLayout,
} from "../lib/tableLayout.ts";
import { PlayingCard } from "./PlayingCard.tsx";
import { pacing } from "../../shared/pacing.ts";
import { useLang } from "../contexts/LanguageContext.tsx";

const BOARD_SLOT_CLASS = "w-[var(--card-md)] h-[calc(var(--card-md)*1.4)] rounded-lg";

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
    return pos.top > 70 ? at(inward * 8, 63) : at(inward * 74, 8);
  }
  const vx = (layout.center.left - pos.left) * 1.7;
  const vy = layout.center.top - pos.top;
  const length = Math.hypot(vx, vy) || 1;
  return at((vx / length) * 125, (vy / length) * 80);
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
      <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-300 text-slate-950 text-xs font-mono font-bold whitespace-nowrap">
        <span className="w-2 h-2 rounded-full bg-rose-600" />
        {label(shown)}
      </span>
    </div>
  );
}

function actionChipClass(action: string): string {
  switch (action) {
    case "All-In":
      return "bg-rose-600 text-white";
    case "Bet":
    case "Raise":
      return "bg-emerald-600 text-white";
    case "Call":
      return "bg-sky-600 text-white";
    default:
      return "bg-slate-600 text-slate-50";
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
  turnProgress,
  usingTimeBank,
  bigBlind,
  showBB,
  fourColorDeck,
  liveHand,
  dealOffset,
  dealSeatOrder,
  reaction,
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
  turnProgress: number | null;
  usingTimeBank: boolean;
  bigBlind: number;
  showBB: boolean;
  fourColorDeck: boolean;
  liveHand: LiveHandStrength | null;
  dealOffset: { x: number; y: number };
  dealSeatOrder: number;
  reaction?: EmojiReaction;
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
        } rounded-lg border border-dashed border-slate-400/70 bg-slate-900/70 hover:border-emerald-400 font-semibold text-slate-200 cursor-pointer`}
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

  return (
    <div
      className={`relative flex items-center select-none ${sideBySide ? "gap-2" : "flex-col"}`}
    >
      {reaction && (
        <div
          key={reaction.id}
          className="absolute -top-8 z-40 animate-reaction-float text-2xl pointer-events-none"
        >
          {reaction.emoji}
        </div>
      )}

      {isWinner && (
        <div className={`absolute z-40 px-2 rounded-full bg-amber-300 text-slate-950 font-extrabold font-mono animate-payout-float pointer-events-none whitespace-nowrap ${
            sideBySide
              ? "-top-5 text-xs py-0.5"
              : layout.compact
                ? "-bottom-3 text-xs leading-[18px]"
                : "-top-6 text-sm py-0.5"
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
                  highlight={isWinner && !isFaceDown}
                />
              </div>
            );
          })}
        </div>
      )}

      <div
        className={`relative rounded-lg border-2 text-center ${
          compact
            ? "w-[84px] px-1 pt-1 pb-2"
            : layout.compact
              ? "w-[132px] px-2 pt-1 pb-2"
              : "min-w-[132px] max-w-[176px] px-2.5 pt-1.5 pb-2.5"
        } ${
          isWinner
            ? "bg-slate-900 border-amber-300"
            : isActing
              ? `bg-slate-900 border-emerald-400 ${isViewer ? "turn-glow" : ""}`
              : "bg-slate-900 border-slate-700"
        } ${!isWinner && (isFolded || seat.sittingOut) ? "opacity-50" : ""}`}
      >
        <div className="flex items-center justify-center gap-1 min-w-0">
          {!seat.isConnected && (
            <span title={t("Disconnected")} className="shrink-0 w-2 h-2 rounded-full bg-rose-500" />
          )}
          <span
            className={`truncate font-semibold text-slate-200 ${
              compact ? "text-xs leading-4" : "text-sm leading-5"
            }`}
          >
            {seat.displayName}
          </span>
        </div>
        <div
          className={`font-mono font-bold text-white leading-tight whitespace-nowrap ${
            compact ? "text-sm" : "text-base"
          }`}
        >
          {formatChips(seat.stack, bigBlind, showBB)}
        </div>
        {(seat.pendingRebuyChips ?? 0) > 0 && (
          <div
            title={t("Added next hand")}
            className="font-mono text-[10px] font-semibold text-amber-300 leading-tight"
          >
            +{formatChips(seat.pendingRebuyChips!, bigBlind, showBB)}
          </div>
        )}
        {liveHand && !isFolded && (
          <div className="mt-0.5 text-[11px] font-medium text-slate-300 truncate">
            {ts(liveHand.detail)}
          </div>
        )}

        {isActing && turnProgress !== null ? (
          <div className="absolute inset-x-1 bottom-0.5 h-1 rounded-full bg-slate-700 overflow-hidden">
            <div
              className={`h-full transition-[width] duration-150 ease-linear ${
                usingTimeBank || turnProgress < 0.25 ? "bg-amber-400" : "bg-emerald-400"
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

        {isDealer && (
          <span
            title="Dealer"
            className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-white border border-slate-400 text-slate-950 text-[11px] font-black flex items-center justify-center"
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
  const rotationOffset = viewerSeatIdx >= 0 ? viewerSeatIdx : 0;
  const layout = computeTableLayout(size.width, size.height, table.config.maxSeats);
  const { compact, center, seats: positions } = layout;
  const cards = compact ? CARD_WIDTHS.compact : CARD_WIDTHS.regular;
  // Between the side seats. Wide tables fit the result and buttons on one line.
  const messageWidth =
    layout.mode === "portrait" ? 196 : layout.mode === "landscape" ? 300 : layout.width * 0.6;
  const bb = table.config.bigBlind;
  const maxSeats = table.config.maxSeats;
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

  const winnerPayouts = new Map<number, number>();
  for (const w of table.winners) {
    winnerPayouts.set(w.seatIndex, (winnerPayouts.get(w.seatIndex) ?? 0) + w.amount);
  }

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
                compact ? "mb-1" : "mb-2 gap-0.5"
              }`}
            >
              <span
                className={`font-mono font-bold text-table-ink ${
                  compact ? "text-base leading-5" : "text-xl"
                }`}
              >
                {t("Pot {amount}", { amount: formatChips(totalPot, bb, showBB) })}
              </span>
              {table.pots.length > 1 && (
                <span className="text-[11px] leading-4 font-mono text-table-ink opacity-90">
                  {table.pots
                    .map(
                      (slice, idx) =>
                        `${idx === 0 ? t("Main") : t("Side {n}", { n: idx })} ${formatChips(slice.amount, bb, showBB)}`
                    )
                    .join(" · ")}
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
            className="absolute top-full left-1/2 -translate-x-1/2 mt-2 flex flex-wrap items-center justify-center gap-1.5"
          >
            {table.winners.length > 0 && (
              <div
                className={`px-3 py-1 rounded-lg bg-amber-300 text-xs text-slate-950 font-semibold text-center line-clamp-2 ${
                  compact ? "" : "sm:text-sm"
                }`}
              >
                {table.winners
                  .map(
                    (w) =>
                      `${t("{name} wins {amount}", {
                          name: w.displayName,
                          amount: formatChips(w.amount, bb, showBB),
                        })}${
                        w.handName ? ` (${ts(w.handName)})` : ""
                      }`
                  )
                  .join(" • ")}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-1.5">
              {showLobby && (
                <div className="flex flex-col items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700">
                  <span className="text-xs text-slate-300">
                    {readyPlayersCount < 2
                      ? t("Waiting for players ({n}/2)", { n: readyPlayersCount })
                      : isViewerHost
                        ? t("{n} players ready", { n: readyPlayersCount })
                        : t("Waiting for the host to start")}
                  </span>
                  {isViewerHost && (
                    <button
                      type="button"
                      disabled={readyPlayersCount < 2}
                      onClick={onStartGame}
                      className="min-h-11 flex items-center gap-1 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-bold cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {t("Start Game")}
                    </button>
                  )}
                </div>
              )}

              {table.gameStarted && table.paused && (
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-900 border border-amber-400 text-xs sm:text-sm font-semibold text-amber-300">
                  <Pause className="w-3.5 h-3.5" />
                  <span>{t("Paused")}</span>
                  {isViewerHost && (
                    <button
                      type="button"
                      onClick={() => onTogglePause(false)}
                      className="ml-1 px-3 min-h-9 whitespace-nowrap rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                    >
                      {t("Resume")}
                    </button>
                  )}
                </div>
              )}

              {nextHandCountdown !== null && (
                <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200">
                  <span className="tabular-nums whitespace-nowrap">
                      {t(compact ? "Next in {n}s" : "Next hand in {n}s", { n: nextHandCountdown })}
                    </span>
                  {isViewerHost && (
                    <button
                      type="button"
                      onClick={onStartGame}
                      className="px-3 min-h-9 whitespace-nowrap rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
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
                  className="min-h-9 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-amber-300 cursor-pointer"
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
            <span className="text-[10px] font-semibold text-slate-400">Burn</span>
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
          <span className="flex absolute z-10 top-0 left-0 items-center gap-1 text-xs text-slate-400">
            <Eye className="w-3.5 h-3.5" /> {t("{n} watching", { n: table.spectatorCount })}
          </span>
        )}

        {/* Pot chips flying to the winner(s) */}
        {table.winners.map((w) => {
          const wp = positions[(w.seatIndex - rotationOffset + maxSeats) % maxSeats];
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
                <span className="w-4 h-4 rounded-full bg-amber-400 border-2 border-amber-200" />
                <span className="w-4 h-4 rounded-full bg-rose-500 border-2 border-rose-200" />
                <span className="w-4 h-4 rounded-full bg-sky-400 border-2 border-sky-200" />
              </div>
            </div>
          );
        })}

        {table.seats.map((seat, seatIdx) => {
          const displayPosIdx = (seatIdx - rotationOffset + maxSeats) % maxSeats;
          const pos = positions[displayPosIdx];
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

import { useEffect, useState } from "react";
import { Rabbit, Eye, Play, Pause } from "lucide-react";
import type {
  EmojiReaction,
  PublicSeatState,
  PublicTableState,
} from "../../shared/types.ts";
import { formatChips } from "../lib/format.ts";
import { PlayingCard } from "./PlayingCard.tsx";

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
}

/**
 * Computes seat anchor positions (percentage left/top) around the oval table,
 * rotated so `viewerSeatIndex` sits at the bottom center (index 0) when seated.
 */
function getSeatPositions(maxSeats: number): Array<{ left: number; top: number }> {
  // Elliptical layout in percentage coordinates around (50%, 50%)
  // Start at 90 degrees (bottom center) and go clockwise
  const positions: Array<{ left: number; top: number }> = [];
  for (let i = 0; i < maxSeats; i++) {
    const angle = Math.PI / 2 + (i / maxSeats) * Math.PI * 2;
    const rx = 44;
    const ry = 41;
    positions.push({
      left: 50 + rx * Math.cos(angle),
      top: 50 + ry * Math.sin(angle),
    });
  }
  return positions;
}

function SeatCard({
  seat,
  seatIndex,
  handNumber,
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
  reaction,
  canClickEmpty,
  onClickEmpty,
}: {
  seat: PublicSeatState | null;
  seatIndex: number;
  handNumber: number;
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
  reaction?: EmojiReaction;
  canClickEmpty: boolean;
  onClickEmpty: () => void;
}) {
  if (!seat) {
    return (
      <button
        type="button"
        disabled={!canClickEmpty}
        onClick={onClickEmpty}
        className={`group flex flex-col items-center justify-center w-24 sm:w-28 h-14 sm:h-16 rounded-xl border border-dashed transition ${
          canClickEmpty
            ? "border-slate-600/70 bg-slate-900/60 hover:border-emerald-400 hover:bg-emerald-950/50 cursor-pointer"
            : "border-slate-800/60 bg-slate-950/30 opacity-50 cursor-default"
        }`}
      >
        <span className="text-[11px] font-medium text-slate-400 group-hover:text-emerald-300">
          {canClickEmpty ? "+ Sit Here" : `Seat ${seatIndex + 1}`}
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

  return (
    <div className="relative flex flex-col items-center select-none">
      {/* Floating Emoji Reaction */}
      {reaction && (
        <div
          key={reaction.id}
          className="absolute -top-9 z-30 animate-reaction-float text-2xl drop-shadow-lg pointer-events-none"
        >
          {reaction.emoji}
        </div>
      )}

      {/* Floating Win Payout Badge */}
      {isWinner && (
        <div className="absolute -top-7 z-30 px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[11px] font-extrabold font-mono shadow-lg animate-payout-float pointer-events-none">
          +{formatChips(winAmount, bigBlind, showBB)}
        </div>
      )}

      {/* Hole Cards */}
      {seat.holeCardsCount > 0 && !isFolded && (
        <div className="flex -space-x-2 mb-1 z-10">
          {seat.visibleCards ? (
            seat.visibleCards.map((card, idx) =>
              card ? (
                <PlayingCard
                  key={`${handNumber}-${seatIndex}-${idx}-v`}
                  card={card}
                  fourColor={fourColorDeck}
                  size={isViewer ? "sm" : "xs"}
                  delayMs={idx * 70}
                />
              ) : (
                <PlayingCard
                  key={`${handNumber}-${seatIndex}-${idx}-h`}
                  faceDown
                  size={isViewer ? "sm" : "xs"}
                  delayMs={idx * 70}
                />
              )
            )
          ) : (
            <>
              <PlayingCard key={`${handNumber}-${seatIndex}-0-b`} faceDown size="xs" delayMs={0} />
              <PlayingCard key={`${handNumber}-${seatIndex}-1-b`} faceDown size="xs" delayMs={70} />
            </>
          )}
        </div>
      )}

      {/* Seat Plate */}
      <div
        className={`relative min-w-[104px] sm:min-w-[126px] rounded-xl px-2.5 py-1.5 border backdrop-blur-md transition-all duration-200 ${
          isWinner
            ? "bg-amber-950/90 border-amber-400 animate-winner-pulse"
            : isActing
              ? "bg-slate-900/95 border-emerald-400 animate-turn-glow"
              : isViewer
                ? "bg-slate-900/90 border-sky-500/50"
                : "bg-slate-900/85 border-slate-700/80"
        } ${isFolded || seat.sittingOut ? "opacity-55" : ""}`}
      >
        <div className="flex items-center gap-2">
          {/* Avatar + Circular Turn Timer */}
          <div className="relative w-8 h-8 shrink-0 flex items-center justify-center">
            {isActing && turnProgress !== null && (
              <svg className="absolute -inset-1.5 w-11 h-11 -rotate-90 pointer-events-none" viewBox="0 0 52 52">
                <circle
                  cx="26"
                  cy="26"
                  r={radius}
                  fill="none"
                  stroke="rgba(148,163,184,0.2)"
                  strokeWidth="3"
                />
                <circle
                  cx="26"
                  cy="26"
                  r={radius}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                />
              </svg>
            )}
            <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-600 flex items-center justify-center text-xs font-bold text-slate-200 overflow-hidden">
              {seat.avatarUrl ? (
                <img src={seat.avatarUrl} alt={seat.displayName} className="w-full h-full object-cover" />
              ) : (
                seat.displayName.slice(0, 2).toUpperCase()
              )}
            </div>
            {!seat.isConnected && (
              <span
                title="Disconnected"
                className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 border border-slate-950"
              />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              <span className="text-xs font-semibold text-white truncate max-w-[74px]">
                {seat.displayName}
              </span>
              {isHost && (
                <span className="text-[9px] px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 font-semibold">
                  H
                </span>
              )}
            </div>
            <div className="text-xs font-mono font-bold text-emerald-300">
              {formatChips(seat.stack, bigBlind, showBB)}
            </div>
          </div>
        </div>

        {/* Status / Action Badge */}
        {(seat.sittingOut || seat.status === "all_in" || seat.lastActionLabel) && (
          <div className="mt-1 flex items-center justify-between gap-1 text-[10px]">
            {seat.sittingOut ? (
              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">Away</span>
            ) : seat.status === "all_in" ? (
              <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold animate-badge-pop">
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

        {/* Dealer / Blinds Markers */}
        <div className="absolute -top-2 -right-2 flex gap-1">
          {isDealer && (
            <span className="w-5 h-5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black flex items-center justify-center shadow border border-amber-200">
              D
            </span>
          )}
          {isSB && !isDealer && (
            <span className="px-1.5 h-5 rounded-full bg-sky-500 text-slate-950 text-[9px] font-extrabold flex items-center justify-center shadow">
              SB
            </span>
          )}
          {isBB && (
            <span className="px-1.5 h-5 rounded-full bg-indigo-500 text-white text-[9px] font-extrabold flex items-center justify-center shadow">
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
}: PokerTableProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (table.turnDeadline === null) return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [table.turnDeadline]);

  const viewerSeatIdx = table.seats.findIndex((s) => s?.userId === currentUserId);
  const rotationOffset = viewerSeatIdx >= 0 ? viewerSeatIdx : 0;
  const positions = getSeatPositions(table.config.maxSeats);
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

  const winnerPayouts = new Map<number, number>();
  for (const w of table.winners) {
    winnerPayouts.set(w.seatIndex, (winnerPayouts.get(w.seatIndex) ?? 0) + w.amount);
  }

  return (
    <div className="relative w-full max-w-5xl mx-auto aspect-[16/10] min-h-[420px] sm:min-h-[500px] flex items-center justify-center my-2 px-4 sm:px-10">
      {/* Outer Rail */}
      <div className="table-rail relative w-[88%] h-[74%] rounded-[999px] p-3 sm:p-5 border border-slate-700/60">
        {/* Inner Felt */}
        <div className="felt-surface relative w-full h-full rounded-[999px] border-2 border-emerald-900/70 flex flex-col items-center justify-center">
          {/* Center Table Watermark */}
          <div className="pointer-events-none select-none text-center opacity-20 mb-1">
            <span className="text-xs sm:text-sm font-bold tracking-[0.25em] uppercase text-emerald-100">
              PokerLounge
            </span>
          </div>

          {/* Pot Display */}
          {totalPot > 0 && (
            <div className="mb-2 sm:mb-3 flex flex-wrap items-center justify-center gap-1.5 z-10">
              <div
                key={totalPot}
                className="px-3 py-1 rounded-full bg-slate-950/75 border border-amber-500/40 text-xs sm:text-sm font-mono font-bold text-amber-300 shadow animate-pot-pop"
              >
                Pot: {formatChips(totalPot, bb, showBB)}
              </div>
              {table.pots.length > 1 &&
                table.pots.map((slice, idx) => (
                  <div
                    key={idx}
                    className="px-2 py-0.5 rounded-full bg-slate-950/60 border border-slate-700 text-[11px] font-mono text-slate-300"
                  >
                    {idx === 0 ? "Main" : `Side ${idx}`}: {formatChips(slice.amount, bb, showBB)}
                  </div>
                ))}
            </div>
          )}

          {/* Community Board + Rabbit Hunt */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 z-10 min-h-[72px] sm:min-h-[90px]">
            {table.board.map((card, idx) => (
              <PlayingCard
                key={`${table.handNumber}-board-${idx}`}
                card={card}
                fourColor={fourColorDeck}
                size="md"
                delayMs={idx < 3 ? idx * 90 : 0}
              />
            ))}
            {table.rabbitHuntCards.map((card, idx) => (
              <PlayingCard
                key={`${table.handNumber}-rabbit-${idx}`}
                card={card}
                fourColor={fourColorDeck}
                size="md"
                ghost
                delayMs={idx * 70}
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
                className="w-12 h-[68px] sm:w-14 sm:h-20 rounded-lg border border-emerald-400/15 bg-black/15"
              />
            ))}
          </div>

          {/* Start Game / Paused / Winner / Rabbit Hunt Overlay */}
          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2 z-10">
            {!table.gameStarted && (
              <div className="flex flex-wrap items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-slate-950/80 border border-slate-700/80 shadow-xl animate-badge-pop">
                <span className="text-xs text-slate-300">
                  {readyPlayersCount < 2
                    ? `Waiting for players (${readyPlayersCount}/2 ready)`
                    : `${readyPlayersCount} players ready`}
                </span>
                {isViewerHost ? (
                  <button
                    type="button"
                    disabled={readyPlayersCount < 2}
                    onClick={onStartGame}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold shadow cursor-pointer transition"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Start Game
                  </button>
                ) : (
                  <span className="text-xs font-medium text-amber-300">
                    Waiting for host to start...
                  </span>
                )}
              </div>
            )}

            {table.gameStarted && table.paused && (
              <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-xs font-semibold text-amber-200 animate-badge-pop">
                <Pause className="w-3.5 h-3.5" />
                <span>Game Paused</span>
                {isViewerHost && (
                  <button
                    type="button"
                    onClick={() => onTogglePause(false)}
                    className="ml-1 px-2.5 py-0.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Resume
                  </button>
                )}
              </div>
            )}

            {table.winners.length > 0 && (
              <div className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-xs text-amber-200 font-medium animate-badge-pop">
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
                className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-amber-400/60 text-xs font-semibold text-amber-300 shadow cursor-pointer transition animate-badge-pop"
              >
                <Rabbit className="w-3.5 h-3.5" />
                Rabbit Hunt
              </button>
            )}
            {table.spectatorCount > 0 && (
              <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-950/50 text-[11px] text-slate-300">
                <Eye className="w-3 h-3" /> {table.spectatorCount}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Seats Positioned Around the Oval */}
      {table.seats.map((seat, seatIdx) => {
        const displayPosIdx =
          (seatIdx - rotationOffset + table.config.maxSeats) %
          table.config.maxSeats;
        const pos = positions[displayPosIdx];
        const latestReaction = reactions
          .filter((r) => r.seatIndex === seatIdx)
          .slice(-1)[0];

        return (
          <div
            key={seatIdx}
            style={{
              left: `${pos.left}%`,
              top: `${pos.top}%`,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
          >
            {/* Current Street Bet Pill */}
            {seat && seat.betThisStreet > 0 && (
              <div key={`${table.handNumber}-${seatIdx}-${seat.betThisStreet}`} className="mb-1 flex justify-center animate-chip-toss">
                <span className="px-2 py-0.5 rounded-full bg-slate-950/90 border border-amber-400/40 text-[11px] font-mono font-bold text-amber-300 shadow">
                  {formatChips(seat.betThisStreet, bb, showBB)}
                </span>
              </div>
            )}

            <SeatCard
              seat={seat}
              seatIndex={seatIdx}
              handNumber={table.handNumber}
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
              reaction={latestReaction}
              canClickEmpty={viewerSeatIdx === -1 && seat === null}
              onClickEmpty={() => onClickEmptySeat(seatIdx)}
            />
          </div>
        );
      })}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, SkipBack, SkipForward, X } from "lucide-react";
import type { HandHistoryRecord } from "../../shared/types.ts";
import { buildReplay, canReplay } from "../lib/handReplay.ts";
import { formatChips } from "../lib/format.ts";
import { PokerTable } from "./PokerTable.tsx";
import { useLang } from "../contexts/LanguageContext.tsx";

const STEP_MS = 1300;
const noop = () => {};

interface HandReplayProps {
  hand: HandHistoryRecord;
  /** The list the hand comes from, in any order. */
  hands: HandHistoryRecord[];
  onChangeHand: (hand: HandHistoryRecord) => void;
  currentUserId: string;
  showBB: boolean;
  fourColorDeck: boolean;
  /** The live game goes on behind the replay. */
  isViewerTurn: boolean;
  onClose: () => void;
}

export function HandReplay({
  hand,
  hands,
  onChangeHand,
  currentUserId,
  showBB,
  fourColorDeck,
  isViewerTurn,
  onClose,
}: HandReplayProps) {
  const { t, ts } = useLang();
  const frames = useMemo(() => buildReplay(hand), [hand]);
  const last = frames.length - 1;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const dialogRef = useRef<HTMLDivElement>(null);
  const atEnd = index >= last;

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!playing || atEnd) return;
    const timer = window.setTimeout(() => setIndex((i) => i + 1), STEP_MS);
    return () => window.clearTimeout(timer);
  }, [playing, atEnd, index]);

  const goTo = (next: number) => {
    setPlaying(false);
    setIndex(Math.max(0, Math.min(last, next)));
  };
  const togglePlay = () => {
    if (atEnd) setIndex(0);
    setPlaying(atEnd || !playing);
  };

  const playable = hands
    .filter(canReplay)
    .sort((a, b) => a.handNumber - b.handNumber);
  const previousHand = playable.filter((h) => h.handNumber < hand.handNumber).at(-1);
  const nextHand = playable.find((h) => h.handNumber > hand.handNumber);

  const frame = frames[index];
  if (!frame) return null;
  const control =
    "w-12 h-12 short:w-11 short:h-11 shrink-0 rounded-full bg-well hover:bg-well-2 text-ink flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-default";

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("Replay: hand #{n}", { n: hand.handNumber })}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        else if (e.key === "ArrowLeft") goTo(index - 1);
        else if (e.key === "ArrowRight") goTo(index + 1);
        else return;
        e.preventDefault();
      }}
      className="fixed inset-0 z-[60] bg-ground felt-ground flex flex-col outline-none short:grid short:grid-cols-[minmax(0,1fr)_236px] short:grid-rows-[auto_auto_minmax(0,1fr)] short:gap-x-2 short:pl-[env(safe-area-inset-left)] short:pr-[max(0.5rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] pb-[max(0.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 short:px-0 short:col-start-2 short:row-start-1">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => previousHand && onChangeHand(previousHand)}
            disabled={!previousHand}
            aria-label={t("Previous hand")}
            title={t("Previous hand")}
            className={control}
          >
            <SkipBack className="w-5 h-5" />
          </button>
          <h2 className="min-w-0 px-1.5 text-base sm:text-xl short:px-0 short:text-sm font-normal leading-tight text-ink text-center tabular-nums">
            {t("Replay: hand #{n}", { n: hand.handNumber })}
          </h2>
          <button
            type="button"
            onClick={() => nextHand && onChangeHand(nextHand)}
            disabled={!nextHand}
            aria-label={t("Next hand")}
            title={t("Next hand")}
            className={control}
          >
            <SkipForward className="w-5 h-5" />
          </button>
        </div>
        <button type="button" onClick={onClose} aria-label={t("Close replay")} className={control}>
          <X className="w-5 h-5" />
        </button>
      </div>

      {isViewerTurn && (
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 mx-3 mb-2 short:mx-0 short:col-start-2 short:row-start-2 min-h-[44px] rounded-full bg-chip text-chip-ink text-sm font-bold cursor-pointer"
        >
          {t("It's your turn. Back to the table")}
        </button>
      )}

      {/* On a phone held sideways the controls are beside the table, like the action bar */}
      <div className="flex-1 min-h-0 px-2 flex items-center justify-center short:h-full short:col-start-1 short:row-start-1 short:row-span-3 short:py-1">
        <PokerTable
          table={frame.table}
          currentUserId={currentUserId}
          showBB={showBB}
          fourColorDeck={fourColorDeck}
          reactions={[]}
          isReplay
          onClickEmptySeat={noop}
          onRabbitHunt={noop}
          onStartGame={noop}
          onTogglePause={noop}
        />
      </div>

      <div className="shrink-0 w-full max-w-2xl mx-auto px-3 pt-2 space-y-2 short:px-0 short:self-end short:col-start-2 short:row-start-3">
        <p
          aria-live="polite"
          className="h-8 leading-8 text-center text-sm font-semibold text-ink truncate"
        >
          {atEnd ? t("Result") : ts(frame.caption).replace(/\d+$/, (n) => formatChips(Number(n), hand.bigBlind, showBB))}
        </p>
        <div className="flex items-center gap-2 short:flex-wrap short:justify-between">
          <button
            type="button"
            onClick={() => goTo(index - 1)}
            disabled={index === 0}
            aria-label={t("Previous step")}
            className={control}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={togglePlay}
            aria-label={atEnd ? t("Play again") : playing ? t("Pause") : t("Play")}
            className={control}
          >
            {atEnd ? (
              <RotateCcw className="w-5 h-5" />
            ) : playing ? (
              <Pause className="w-5 h-5" />
            ) : (
              <Play className="w-5 h-5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => goTo(index + 1)}
            disabled={atEnd}
            aria-label={t("Next step")}
            className={control}
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <input
            type="range"
            aria-label={t("Step")}
            min={0}
            max={last}
            value={index}
            onChange={(e) => goTo(Number(e.target.value))}
            className="poker-slider flex-1 short:order-first short:basis-full min-w-0 cursor-pointer"
          />
          <span className="shrink-0 text-xs font-mono text-ink-2">
            {index + 1}/{frames.length}
          </span>
        </div>
      </div>
    </div>
  );
}

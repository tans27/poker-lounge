import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from "lucide-react";
import type { HandHistoryRecord } from "../../shared/types.ts";
import { buildReplay } from "../lib/handReplay.ts";
import { PokerTable } from "./PokerTable.tsx";
import { useLang } from "../contexts/LanguageContext.tsx";

const STEP_MS = 1300;
const noop = () => {};

interface HandReplayProps {
  hand: HandHistoryRecord;
  currentUserId: string;
  showBB: boolean;
  fourColorDeck: boolean;
  /** The live game goes on behind the replay. */
  isViewerTurn: boolean;
  onClose: () => void;
}

export function HandReplay({
  hand,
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

  const frame = frames[index];
  if (!frame) return null;
  const control =
    "w-12 h-12 shrink-0 rounded-full bg-well hover:bg-well-2 text-ink flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-default";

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
      className="fixed inset-0 z-[60] bg-ground felt-ground flex flex-col outline-none pt-[env(safe-area-inset-top)] pb-[max(0.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2">
        <h2 className="text-lg sm:text-xl font-normal leading-tight text-ink">
          {t("Replay: hand #{n}", { n: hand.handNumber })}
        </h2>
        <button type="button" onClick={onClose} aria-label={t("Close replay")} className={control}>
          <X className="w-5 h-5" />
        </button>
      </div>

      {isViewerTurn && (
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 mx-3 mb-2 min-h-[44px] rounded-full bg-chip text-chip-ink text-sm font-bold cursor-pointer"
        >
          {t("It's your turn. Back to the table")}
        </button>
      )}

      <div className="flex-1 min-h-0 px-2 flex items-center justify-center">
        <PokerTable
          table={frame.table}
          currentUserId={currentUserId}
          showBB={showBB}
          fourColorDeck={fourColorDeck}
          reactions={[]}
          oddsEveryStreet
          onClickEmptySeat={noop}
          onRabbitHunt={noop}
          onStartGame={noop}
          onTogglePause={noop}
        />
      </div>

      <div className="shrink-0 w-full max-w-2xl mx-auto px-3 pt-2 space-y-2">
        <p
          aria-live="polite"
          className="h-8 leading-8 text-center text-sm font-semibold text-ink truncate"
        >
          {atEnd ? t("Result") : ts(frame.caption)}
        </p>
        <div className="flex items-center gap-2">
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
            className="poker-slider flex-1 min-w-0 cursor-pointer"
          />
          <span className="shrink-0 text-xs font-mono text-ink-2">
            {index + 1}/{frames.length}
          </span>
        </div>
      </div>
    </div>
  );
}

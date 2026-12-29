import { useCallback, useEffect, useRef } from "react";
import type { PublicTableState } from "../../shared/types.ts";

interface QueuedSnapshot {
  state: PublicTableState;
  receivedAt: number;
}

/** Minimum time a player action stays visible when several updates arrive at once. */
const BURST_GAP_MS = 250;
const MAX_QUEUED = 4;

/** Cheap signature of everything a player "sees" as an action. */
function actionSignature(t: PublicTableState): string {
  const seats = t.seats
    .map((s) =>
      s ? `${s.seatIndex}:${s.lastActionLabel ?? ""}:${s.status}:${s.betThisStreet}` : "-"
    )
    .join("|");
  return `${t.handNumber}#${t.board.length}#${seats}`;
}

/**
 * The server paces the game. This only smooths network hiccups: when several
 * snapshots arrive together they are shown one after another instead of
 * jumping to the last one. It never delays the viewer's own turn.
 */
export function useSnapshotQueue(
  onApply: (next: PublicTableState, prev: PublicTableState | null, receivedAt: number) => void
) {
  const queueRef = useRef<QueuedSnapshot[]>([]);
  const shownRef = useRef<PublicTableState | null>(null);
  const shownAtRef = useRef(0);
  const timerRef = useRef<number | undefined>(undefined);
  const onApplyRef = useRef(onApply);

  useEffect(() => {
    onApplyRef.current = onApply;
  }, [onApply]);

  const clearTimer = useCallback(() => {
    window.clearTimeout(timerRef.current);
    timerRef.current = undefined;
  }, []);

  const pump = useCallback(() => {
    clearTimer();
    while (queueRef.current.length > 0) {
      const queue = queueRef.current;
      const { state, receivedAt } = queue[0];
      const prev = shownRef.current;

      const hurry =
        document.hidden ||
        queue.length > MAX_QUEUED ||
        queue[queue.length - 1].state.legalActions !== null;
      if (prev && !hurry && actionSignature(prev) !== actionSignature(state)) {
        const wait = BURST_GAP_MS - (Date.now() - shownAtRef.current);
        if (wait > 0) {
          timerRef.current = window.setTimeout(pump, wait);
          return;
        }
      }

      queue.shift();
      shownRef.current = state;
      shownAtRef.current = Date.now();
      onApplyRef.current(state, prev, receivedAt);
    }
  }, [clearTimer]);

  const push = useCallback(
    (state: PublicTableState) => {
      queueRef.current.push({ state, receivedAt: Date.now() });
      pump();
    },
    [pump]
  );

  useEffect(() => {
    document.addEventListener("visibilitychange", pump);
    return () => {
      document.removeEventListener("visibilitychange", pump);
      clearTimer();
    };
  }, [pump, clearTimer]);

  /** Drop pending snapshots (e.g. on reconnect) so stale events never replay. */
  const reset = useCallback(() => {
    queueRef.current = [];
    shownRef.current = null;
    clearTimer();
  }, [clearTimer]);

  return { push, reset };
}

import { useEffect, useReducer } from "react";
import type { Card } from "../../shared/types.ts";
import { computeEquity, equitySteps, type AllInHands } from "./equity.ts";

/** Same cards, same answer. Replays go back and forth through the same few. */
const cache = new Map<string, number[]>();
const MAX_CACHED = 60;
/** Leaves most of a frame to the animations. */
const SLICE_MS = 4;

function remember(key: string, shares: number[]): number[] {
  if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
  cache.set(key, shares);
  return shares;
}

/**
 * Chance to win per hand. From the flop on it is there at once. Before the flop it takes
 * many random boards: those are played in small slices, so cards that are being turned
 * over keep moving. Until then the answer is null.
 */
export function useEquity(allIn: AllInHands | null, board: Card[]): number[] | null {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const key = allIn && JSON.stringify([allIn.hands, board]);
  const known = key ? (cache.get(key) ?? null) : null;
  const shares =
    known ?? (key && allIn && board.length >= 3 ? remember(key, computeEquity(allIn.hands, board)) : null);
  const waiting = shares === null ? key : null;

  useEffect(() => {
    if (!waiting) return;
    const [hands, cards] = JSON.parse(waiting) as [Card[][], Card[]];
    const steps = equitySteps(hands, cards);
    let timer = window.setTimeout(function slice() {
      const until = performance.now() + SLICE_MS;
      do {
        const step = steps.next();
        if (step.done) {
          remember(waiting, step.value);
          refresh();
          return;
        }
      } while (performance.now() < until);
      timer = window.setTimeout(slice);
    });
    return () => window.clearTimeout(timer);
  }, [waiting]);

  return shares;
}

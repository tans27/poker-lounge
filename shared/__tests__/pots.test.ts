import { describe, expect, it } from "vitest";
import { calculateSidePots, distributePots } from "../pots.ts";
import { evaluateHand } from "../evaluator.ts";
import type { Card } from "../types.ts";

const c = (rank: Card["rank"], suit: Card["suit"]): Card => ({ rank, suit });

describe("Side Pots & Distribution", () => {
  it("splits multi-way all-in side pots accurately including folded dead money", () => {
    const contributions = new Map<number, number>([
      [0, 100], // short stack all-in
      [1, 300], // medium all-in
      [2, 50],  // folded dead money
      [3, 300], // covered caller
    ]);
    const eligible = new Set([0, 1, 3]);

    const pots = calculateSidePots(contributions, eligible);

    // Up to 50: 4 players * 50 = 200, eligible [0,1,3]
    // 50..100: 3 players * 50 = 150, eligible [0,1,3] -> merged = 350
    // 100..300: 2 players * 200 = 400, eligible [1,3]
    expect(pots).toEqual([
      { amount: 350, eligibleSeats: [0, 1, 3] },
      { amount: 400, eligibleSeats: [1, 3] },
    ]);
  });

  it("awards odd chip clockwise starting left of dealer on tied pots", () => {
    const pots = [{ amount: 101, eligibleSeats: [0, 2] }];
    const board = [c(14, "s"), c(13, "s"), c(12, "s"), c(11, "s"), c(10, "s")];
    const eval0 = evaluateHand([c(2, "h"), c(3, "h"), ...board]);
    const eval2 = evaluateHand([c(4, "d"), c(5, "d"), ...board]);
    const evals = new Map([
      [0, eval0],
      [2, eval2],
    ]);

    // Dealer is seat 1 -> left of dealer is seat 2 first, then seat 0
    const payouts = distributePots(pots, evals, 1, 6);
    expect(payouts.get(2)).toBe(51);
    expect(payouts.get(0)).toBe(50);
  });
});

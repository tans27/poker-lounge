import type { PotSlice } from "./types.ts";
import type { EvaluatedHand } from "./evaluator.ts";

/**
 * Splits total committed chips per seat into main and side pots.
 * Contributions from folded players are included as dead money in the appropriate slices,
 * while only seats in `eligibleSeats` can win a slice.
 */
export function calculateSidePots(
  contributions: Map<number, number>,
  eligibleSeats: Set<number>
): PotSlice[] {
  const nonZero = Array.from(contributions.entries()).filter(([, amt]) => amt > 0);
  if (nonZero.length === 0) return [];

  const uniqueLevels = Array.from(new Set(nonZero.map(([, amt]) => amt))).sort((a, b) => a - b);

  const slices: PotSlice[] = [];
  let prevLevel = 0;

  for (const level of uniqueLevels) {
    const delta = level - prevLevel;
    if (delta <= 0) continue;

    let sliceAmount = 0;
    const sliceEligible: number[] = [];

    for (const [seatIndex, contributed] of nonZero) {
      if (contributed >= level) {
        sliceAmount += delta;
        if (eligibleSeats.has(seatIndex)) {
          sliceEligible.push(seatIndex);
        }
      }
    }

    if (sliceAmount > 0) {
      // Merge consecutive slices that have the exact same set of eligible seats
      const sortedEligible = [...sliceEligible].sort((a, b) => a - b);
      const last = slices[slices.length - 1];
      if (
        last &&
        last.eligibleSeats.length === sortedEligible.length &&
        last.eligibleSeats.every((s, idx) => s === sortedEligible[idx])
      ) {
        last.amount += sliceAmount;
      } else if (sortedEligible.length > 0) {
        slices.push({ amount: sliceAmount, eligibleSeats: sortedEligible });
      } else if (last) {
        // Dead money above all eligible all-ins (should not occur in valid betting, but safe fallback)
        last.amount += sliceAmount;
      }
    }

    prevLevel = level;
  }

  return slices;
}

export interface PotPayout {
  seatIndex: number;
  amount: number;
}

/**
 * Distributes each pot slice to the highest-scoring eligible seat(s).
 * Odd chips from integer division are awarded clockwise starting left of dealerSeat.
 */
export function distributePots(
  pots: PotSlice[],
  handEvaluations: Map<number, EvaluatedHand>,
  dealerSeat: number,
  maxSeats: number
): Map<number, number> {
  const payouts = new Map<number, number>();

  for (const pot of pots) {
    if (pot.amount <= 0 || pot.eligibleSeats.length === 0) continue;

    let bestScore = -1;
    let winners: number[] = [];

    for (const seatIndex of pot.eligibleSeats) {
      const evaluated = handEvaluations.get(seatIndex);
      if (!evaluated) continue;
      if (evaluated.score > bestScore) {
        bestScore = evaluated.score;
        winners = [seatIndex];
      } else if (evaluated.score === bestScore) {
        winners.push(seatIndex);
      }
    }

    if (winners.length === 0) continue;

    const share = Math.floor(pot.amount / winners.length);
    let remainder = pot.amount % winners.length;

    // Order winners clockwise starting immediately left of dealerSeat
    const clockwiseWinners = [...winners].sort((a, b) => {
      const distA = (a - dealerSeat - 1 + maxSeats * 2) % maxSeats;
      const distB = (b - dealerSeat - 1 + maxSeats * 2) % maxSeats;
      return distA - distB;
    });

    for (const seatIndex of clockwiseWinners) {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder--;
      payouts.set(seatIndex, (payouts.get(seatIndex) ?? 0) + share + extra);
    }
  }

  return payouts;
}

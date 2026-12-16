import type { Card, Rank } from "./types.ts";
import { rankToChar } from "./cards.ts";

export enum HandCategory {
  HighCard = 0,
  OnePair = 1,
  TwoPair = 2,
  ThreeOfAKind = 3,
  Straight = 4,
  Flush = 5,
  FullHouse = 6,
  FourOfAKind = 7,
  StraightFlush = 8,
}

export interface EvaluatedHand {
  category: HandCategory;
  categoryName: string;
  score: number;
  bestFive: Card[];
  description: string;
}

const CATEGORY_NAMES: Record<HandCategory, string> = {
  [HandCategory.HighCard]: "High Card",
  [HandCategory.OnePair]: "One Pair",
  [HandCategory.TwoPair]: "Two Pair",
  [HandCategory.ThreeOfAKind]: "Three of a Kind",
  [HandCategory.Straight]: "Straight",
  [HandCategory.Flush]: "Flush",
  [HandCategory.FullHouse]: "Full House",
  [HandCategory.FourOfAKind]: "Four of a Kind",
  [HandCategory.StraightFlush]: "Straight Flush",
};

function encodeScore(category: HandCategory, tiebreakers: number[]): number {
  let score = category;
  for (let i = 0; i < 5; i++) {
    score = score * 15 + (tiebreakers[i] ?? 0);
  }
  return score;
}

function getStraightHighRank(sortedRanksDesc: number[]): number | null {
  const unique = Array.from(new Set(sortedRanksDesc));
  if (unique.length !== 5) return null;
  if (unique[0] - unique[4] === 4) {
    return unique[0];
  }
  // Wheel straight: A-5-4-3-2
  if (unique[0] === 14 && unique[1] === 5 && unique[2] === 4 && unique[3] === 3 && unique[4] === 2) {
    return 5;
  }
  return null;
}

function evaluateFive(cards: Card[]): EvaluatedHand {
  const sorted = [...cards].sort((a, b) => b.rank - a.rank);
  const ranks = sorted.map((c) => c.rank);
  const isFlush = sorted.every((c) => c.suit === sorted[0].suit);
  const straightHigh = getStraightHighRank(ranks);

  if (isFlush && straightHigh !== null) {
    const isRoyal = straightHigh === 14;
    return {
      category: HandCategory.StraightFlush,
      categoryName: isRoyal ? "Royal Flush" : "Straight Flush",
      score: encodeScore(HandCategory.StraightFlush, [straightHigh]),
      bestFive: sorted,
      description: isRoyal
        ? "Royal Flush"
        : `Straight Flush, ${rankToChar(straightHigh as Rank)} high`,
    };
  }

  const counts = new Map<Rank, number>();
  for (const r of ranks) {
    counts.set(r, (counts.get(r) ?? 0) + 1);
  }

  const groups = Array.from(counts.entries()).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return b[0] - a[0];
  });

  if (groups[0][1] === 4) {
    const quad = groups[0][0];
    const kicker = groups[1][0];
    return {
      category: HandCategory.FourOfAKind,
      categoryName: CATEGORY_NAMES[HandCategory.FourOfAKind],
      score: encodeScore(HandCategory.FourOfAKind, [quad, kicker]),
      bestFive: sorted,
      description: `Four of a Kind, ${rankToChar(quad)}s`,
    };
  }

  if (groups[0][1] === 3 && groups[1][1] === 2) {
    const trips = groups[0][0];
    const pair = groups[1][0];
    return {
      category: HandCategory.FullHouse,
      categoryName: CATEGORY_NAMES[HandCategory.FullHouse],
      score: encodeScore(HandCategory.FullHouse, [trips, pair]),
      bestFive: sorted,
      description: `Full House, ${rankToChar(trips)}s full of ${rankToChar(pair)}s`,
    };
  }

  if (isFlush) {
    return {
      category: HandCategory.Flush,
      categoryName: CATEGORY_NAMES[HandCategory.Flush],
      score: encodeScore(HandCategory.Flush, ranks),
      bestFive: sorted,
      description: `Flush, ${rankToChar(ranks[0])} high`,
    };
  }

  if (straightHigh !== null) {
    return {
      category: HandCategory.Straight,
      categoryName: CATEGORY_NAMES[HandCategory.Straight],
      score: encodeScore(HandCategory.Straight, [straightHigh]),
      bestFive: sorted,
      description: `Straight, ${rankToChar(straightHigh as Rank)} high`,
    };
  }

  if (groups[0][1] === 3) {
    const trips = groups[0][0];
    const k1 = groups[1][0];
    const k2 = groups[2][0];
    return {
      category: HandCategory.ThreeOfAKind,
      categoryName: CATEGORY_NAMES[HandCategory.ThreeOfAKind],
      score: encodeScore(HandCategory.ThreeOfAKind, [trips, k1, k2]),
      bestFive: sorted,
      description: `Three of a Kind, ${rankToChar(trips)}s`,
    };
  }

  if (groups[0][1] === 2 && groups[1][1] === 2) {
    const highPair = groups[0][0];
    const lowPair = groups[1][0];
    const kicker = groups[2][0];
    return {
      category: HandCategory.TwoPair,
      categoryName: CATEGORY_NAMES[HandCategory.TwoPair],
      score: encodeScore(HandCategory.TwoPair, [highPair, lowPair, kicker]),
      bestFive: sorted,
      description: `Two Pair, ${rankToChar(highPair)}s & ${rankToChar(lowPair)}s`,
    };
  }

  if (groups[0][1] === 2) {
    const pair = groups[0][0];
    const k1 = groups[1][0];
    const k2 = groups[2][0];
    const k3 = groups[3][0];
    return {
      category: HandCategory.OnePair,
      categoryName: CATEGORY_NAMES[HandCategory.OnePair],
      score: encodeScore(HandCategory.OnePair, [pair, k1, k2, k3]),
      bestFive: sorted,
      description: `Pair of ${rankToChar(pair)}s`,
    };
  }

  return {
    category: HandCategory.HighCard,
    categoryName: CATEGORY_NAMES[HandCategory.HighCard],
    score: encodeScore(HandCategory.HighCard, ranks),
    bestFive: sorted,
    description: `${rankToChar(ranks[0])} High`,
  };
}

export function evaluateHand(cards: Card[]): EvaluatedHand {
  if (cards.length < 5) {
    throw new Error(`Cannot evaluate hand with fewer than 5 cards (got ${cards.length})`);
  }
  if (cards.length === 5) {
    return evaluateFive(cards);
  }

  let best: EvaluatedHand | null = null;
  const n = cards.length;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const candidate = evaluateFive([cards[a], cards[b], cards[c], cards[d], cards[e]]);
            if (!best || candidate.score > best.score) {
              best = candidate;
            }
          }
        }
      }
    }
  }
  return best!;
}

export type HandStrengthTier = "low" | "medium" | "strong" | "monster";

export interface LiveHandStrength {
  category: HandCategory;
  categoryName: string;
  detail: string;
  tier: HandStrengthTier;
}

function mapCategoryToTier(category: HandCategory): HandStrengthTier {
  if (category >= HandCategory.Straight) return "monster";
  if (category >= HandCategory.TwoPair) return "strong";
  if (category === HandCategory.OnePair) return "medium";
  return "low";
}

/**
 * Evaluates a player's current made hand strength from hole cards and any dealt board cards.
 * Returns null when fewer than 2 hole cards are available.
 */
export function evaluateLiveHand(
  holeCards: Card[],
  board: Card[]
): LiveHandStrength | null {
  if (holeCards.length < 2) return null;

  if (board.length === 0) {
    const [first, second] = holeCards;
    if (first.rank === second.rank) {
      return {
        category: HandCategory.OnePair,
        categoryName: "Pocket Pair",
        detail: `Pair of ${rankToChar(first.rank)}s`,
        tier: first.rank >= 10 ? "strong" : "medium",
      };
    }
    const highRank = Math.max(first.rank, second.rank) as Rank;
    return {
      category: HandCategory.HighCard,
      categoryName: CATEGORY_NAMES[HandCategory.HighCard],
      detail: `${rankToChar(highRank)} High`,
      tier: "low",
    };
  }

  if (board.length < 3) return null;

  const evaluated = evaluateHand([...holeCards, ...board]);
  return {
    category: evaluated.category,
    categoryName: evaluated.categoryName,
    detail: evaluated.description,
    tier: mapCategoryToTier(evaluated.category),
  };
}

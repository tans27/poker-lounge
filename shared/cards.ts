import type { Card, Rank, Suit } from "./types.ts";

export const SUITS: readonly Suit[] = ["s", "h", "d", "c"] as const;
export const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const;

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit });
    }
  }
  return deck;
}

export function shuffleDeck(deck: Card[] = createDeck()): Card[] {
  const copy = deck.map((c) => ({ ...c }));
  const randomBuffer = new Uint32Array(copy.length);
  crypto.getRandomValues(randomBuffer);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomBuffer[i] % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/** Display labels for ranks. Data values (rank 10, code "T") are never changed. */
export const RANK_LABELS: Record<Rank, string> = {
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
};

/** Shared display formatter for a rank (10 is shown as "10", never "T"). */
export function formatRank(rank: Rank): string {
  return RANK_LABELS[rank];
}

/** @deprecated display alias kept for existing callers; use formatRank. */
export function rankToChar(rank: Rank): string {
  return formatRank(rank);
}

/** Compact machine code for a rank ("T" for ten); not for display. */
function rankToCode(rank: Rank): string {
  return rank === 10 ? "T" : formatRank(rank);
}

export function suitToSymbol(suit: Suit): string {
  switch (suit) {
    case "s":
      return "♠";
    case "h":
      return "♥";
    case "d":
      return "♦";
    case "c":
      return "♣";
  }
}

export function formatCard(card: Card): string {
  return `${rankToChar(card.rank)}${suitToSymbol(card.suit)}`;
}

export function cardCode(card: Card): string {
  return `${rankToCode(card.rank)}${card.suit}`;
}

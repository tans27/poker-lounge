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

export function rankToChar(rank: Rank): string {
  switch (rank) {
    case 14:
      return "A";
    case 13:
      return "K";
    case 12:
      return "Q";
    case 11:
      return "J";
    case 10:
      return "T";
    default:
      return String(rank);
  }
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
  return `${rankToChar(card.rank)}${card.suit}`;
}

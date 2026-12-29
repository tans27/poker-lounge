import { evaluateHand } from "../../shared/evaluator.ts";
import type { Card, PublicTableState } from "../../shared/types.ts";

export const cardKey = (card: Card): string => `${card.rank}${card.suit}`;

/** The cards that make up the winning hands, or null when nobody had to show. */
export function getWinningCards(
  table: Pick<PublicTableState, "winners" | "board">
): Set<string> | null {
  const shown = table.winners.filter((w) => w.handName && w.cards?.length === 2);
  if (shown.length === 0 || table.board.length < 5) return null;
  return new Set(
    shown.flatMap((w) => evaluateHand([...w.cards!, ...table.board]).bestFive.map(cardKey))
  );
}

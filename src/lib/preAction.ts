import type { ActionType, LegalActions, PublicTableState } from "../../shared/types.ts";

/**
 * A choice made before the viewer's turn. It remembers the price it was made
 * at, so "Call 40" can never turn into calling a later raise.
 */
export interface PreAction {
  type: "fold" | "call";
  toCall: number;
  handNumber: number;
  street: string;
}

/** What the viewer still has to pay to stay in, capped by their stack. */
export function getAmountToCall(table: PublicTableState, userId: string): number {
  const seat = table.seats.find((s) => s?.userId === userId);
  if (!seat) return 0;
  return Math.min(seat.stack, Math.max(0, table.currentBet - seat.betThisStreet));
}

export function isPreActionValid(
  pre: PreAction,
  table: PublicTableState,
  userId: string
): boolean {
  if (pre.handNumber !== table.handNumber || pre.street !== table.street) return false;
  return pre.type === "fold" || pre.toCall === getAmountToCall(table, userId);
}

export function resolvePreAction(pre: PreAction, legal: LegalActions): ActionType | null {
  if (legal.canCheck) return "check";
  if (pre.type === "fold") return legal.canFold ? "fold" : null;
  return legal.canCall && legal.callAmount === pre.toCall ? "call" : null;
}

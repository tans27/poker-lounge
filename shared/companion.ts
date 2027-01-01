import type { PublicSeatState, PublicTableState } from "./types.ts";

/** Drawn characters a player can have beside them. Their pictures are in Companion.tsx. */
export const COMPANIONS = [
  { id: "linh", name: "Linh" },
  { id: "vy", name: "Vy" },
  { id: "mai", name: "Mai" },
  { id: "ngoc", name: "Ngọc" },
  { id: "sara", name: "Sara" },
  { id: "kim", name: "Kim" },
  { id: "hana", name: "Hana" },
  { id: "tuan", name: "Tuấn" },
  { id: "long", name: "Long" },
  { id: "phong", name: "Anh 7" },
  { id: "nam", name: "Anh 10" },
  { id: "ba", name: "Thầy Ba" },
] as const;

export type CompanionId = (typeof COMPANIONS)[number]["id"];
export type CompanionMood = "idle" | "nervous" | "win" | "lose" | "fold" | "sleep";

export function companionId(value: unknown): CompanionId | null {
  return COMPANIONS.find((c) => c.id === value)?.id ?? null;
}

/** What a player may save: null is "no companion", undefined changes nothing. */
export function cleanCompanion(value: unknown): CompanionId | null | undefined {
  return value === null ? null : (companionId(value) ?? undefined);
}

/**
 * How a companion feels. It only looks at what the whole table can see, never at
 * cards, so it cannot give a hand away.
 */
export function companionMood(
  table: Pick<PublicTableState, "winners">,
  seat: Pick<
    PublicSeatState,
    "seatIndex" | "status" | "sittingOut" | "totalCommittedThisHand"
  >
): CompanionMood {
  const won = table.winners
    .filter((w) => w.seatIndex === seat.seatIndex)
    .reduce((sum, w) => sum + w.amount, 0);
  // Getting only unused chips or a small side pot back is still a loss
  if (won > 0) return won >= seat.totalCommittedThisHand ? "win" : "lose";
  if (seat.sittingOut || seat.status === "sitting_out") return "sleep";
  if (seat.status === "folded") return "fold";
  if (table.winners.length > 0) {
    return seat.status !== "waiting_next_hand" && seat.totalCommittedThisHand > 0 ? "lose" : "idle";
  }
  return seat.status === "all_in" ? "nervous" : "idle";
}

/** 2 or 3: the stack is at least that many times everything the player bought in for. */
export type CompanionBoost = 1 | 2 | 3;

/**
 * Rebuys count as buy-in, so losing and buying again never earns a boost. During a hand
 * the chips already bet still count: the boost only changes with the result.
 */
export function companionBoost(
  table: Pick<PublicTableState, "winners" | "ledger">,
  seat: Pick<PublicSeatState, "userId" | "stack" | "totalCommittedThisHand">
): CompanionBoost {
  const buyIn = table.ledger.find((e) => e.userId === seat.userId)?.totalBuyIn ?? 0;
  if (buyIn <= 0) return 1;
  const stack = seat.stack + (table.winners.length > 0 ? 0 : seat.totalCommittedThisHand);
  return stack >= buyIn * 3 ? 3 : stack >= buyIn * 2 ? 2 : 1;
}

import { describe, expect, it } from "vitest";
import { cleanCompanion, companionBoost, companionMood } from "../companion.ts";
import type { HandWinnerInfo, SeatState } from "../types.ts";

const seat = (status: SeatState["status"], extra = {}) => ({
  seatIndex: 1, status, sittingOut: false, totalCommittedThisHand: 100, ...extra,
});
const wonBy = (seatIndex: number, amount = 200) => ({ winners: [{ seatIndex, amount } as HandWinnerInfo] });
const playing = { winners: [] };

describe("companions", () => {
  it("react to what the whole table can see", () => {
    expect(companionMood(playing, seat("active"))).toBe("idle");
    expect(companionMood(playing, seat("all_in"))).toBe("nervous");
    expect(companionMood(playing, seat("folded"))).toBe("fold");
    expect(companionMood(playing, seat("active", { sittingOut: true }))).toBe("sleep");
    expect(companionMood(wonBy(1), seat("all_in"))).toBe("win");
    expect(companionMood(wonBy(2), seat("all_in"))).toBe("lose");
    expect(companionMood(wonBy(2), seat("folded"))).toBe("fold");
    expect(companionMood(wonBy(1, 30), seat("all_in"))).toBe("lose"); // Unused chips returned
    // Sat down during the hand: nothing lost
    expect(companionMood(wonBy(2), seat("waiting_next_hand", { totalCommittedThisHand: 0 }))).toBe("idle");
  });

  it("only accepts known characters, and tells none from unchanged", () => {
    expect(cleanCompanion("linh")).toBe("linh");
    expect(cleanCompanion(null)).toBeNull();
    expect(cleanCompanion(undefined)).toBeUndefined();
    expect(cleanCompanion("https://example.com/x.png")).toBeUndefined();
  });
});

describe("companion boost", () => {
  const boost = (stack: number, buyIn: number, bet = 0, over = false) =>
    companionBoost(
      {
        ledger: [{ userId: "u1", totalBuyIn: buyIn }],
        winners: over ? [{ seatIndex: 2, userId: "u2", amount: 1 }] : [],
      } as unknown as Parameters<typeof companionBoost>[0],
      { userId: "u1", stack, totalCommittedThisHand: bet }
    );

  it("starts at exactly 2 and 3 times everything bought in", () => {
    expect([1000, 1999, 2000, 2999, 3000, 9000].map((s) => boost(s, 1000))).toEqual([1, 1, 2, 2, 3, 3]);
    expect(boost(2000, 2000)).toBe(1); // After a rebuy
    expect(boost(1000, 0)).toBe(1);
  });

  it("changes with the result, not with a bet", () => {
    expect(boost(1500, 1000, 500)).toBe(2);
    expect(boost(1500, 1000, 500, true)).toBe(1);
  });

  it("is off where there is no ledger, as in a replay", () => {
    expect(
      companionBoost({ ledger: [], winners: [] }, { userId: "u1", stack: 9000, totalCommittedThisHand: 0 })
    ).toBe(1);
  });
});

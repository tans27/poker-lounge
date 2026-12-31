import { describe, expect, it } from "vitest";
import { cleanCompanion, companionMood } from "../companion.ts";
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

import { describe, expect, it } from "vitest";
import type { Card, HandWinnerInfo, LegalActions, TableConfig } from "../../../shared/types.ts";
import { getBetPresets } from "../betSizes.ts";
import { getWinningCards } from "../winningCards.ts";

const config = { smallBlind: 10, bigBlind: 20 } as TableConfig;
const legal = (over: Partial<LegalActions>): LegalActions => ({
  canFold: true, canCheck: false, canCall: true, callAmount: 20, canBet: false, canRaise: true,
  minBetOrRaiseTo: 40, maxBetOrRaiseTo: 1000, potSize: 30, ...over,
});
const sizes = (...args: Parameters<typeof getBetPresets>) =>
  getBetPresets(...args).map((p) => `${p.label}=${p.value}${p.available ? "" : " off"}`);

describe("getBetPresets", () => {
  it("uses big blinds to open and multiples to re-raise", () => {
    expect(sizes({ street: "preflop", currentBet: 20, config }, legal({}))).toEqual([
      "Min=40", "2.5 BB=50", "3 BB=60", "Pot=70", "All-In=1000",
    ]);
    expect(
      sizes(
        { street: "preflop", currentBet: 60, config },
        legal({ callAmount: 60, minBetOrRaiseTo: 100, potSize: 90 })
      )
    ).toEqual(["Min=100", "2.5x=150", "3x=180", "Pot=210", "All-In=1000"]);
  });

  it("uses the pot after the flop and turns off sizes that are not possible", () => {
    expect(
      sizes(
        { street: "flop", currentBet: 0, config },
        legal({ callAmount: 0, minBetOrRaiseTo: 20, maxBetOrRaiseTo: 80, potSize: 100 })
      )
    ).toEqual(["Min=20", "½ Pot=50", "¾ Pot=75", "Pot=100 off", "All-In=80"]);
  });
});

describe("getWinningCards", () => {
  const cards = (text: string): Card[] =>
    text.split(" ").map((c) => ({ rank: Number(c.slice(0, -1)), suit: c.slice(-1) }) as Card);
  const winner = (hole: string, handName?: string) =>
    ({ seatIndex: 0, userId: "u", displayName: "U", amount: 1, cards: cards(hole), handName }) as HandWinnerInfo;
  const board = cards("14s 13s 9d 4c 2h");

  it("marks exactly the five cards that won", () => {
    const won = getWinningCards({ board, winners: [winner("14h 3c", "Pair of As")] })!;
    expect([...won].sort()).toEqual(["13s", "14h", "14s", "4c", "9d"].sort());
  });

  it("marks both hands on a split and nothing when everyone folded", () => {
    const split = getWinningCards({ board, winners: [winner("14h 12c", "x"), winner("14d 12d", "x")] })!;
    expect(split.has("14h") && split.has("14d") && !split.has("2h")).toBe(true);
    expect(getWinningCards({ board, winners: [winner("14h 3c")] })).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import {
  applyAction,
  createInitialTableState,
  getLegalActions,
  runPendingStep,
  seatPlayer,
  startHand,
  type TableEngineState,
} from "../engine.ts";
import type { AnteType } from "../types.ts";

let clock = 0;
const now = () => (clock += 60_000);

/** Seat 0 deals. Three or more players: seat 1 is the small blind, seat 2 the big blind. */
function deal(stacks: number[], ante = 0, anteType: AnteType = "none"): TableEngineState {
  const state = createInitialTableState(
    "t",
    {
      name: "Short", smallBlind: 10, bigBlind: 20, ante, anteType,
      minBuyIn: 1, maxBuyIn: 5000, maxSeats: 6, turnTimerSeconds: 30,
      timeBankSeconds: 0, rabbitHuntEnabled: true, hasPassword: false,
    },
    "u0"
  );
  stacks.forEach((stack, i) => seatPlayer(state, i, `u${i}`, `P${i}`, null, stack, 0));
  state.dealerSeat = stacks.length - 1;
  startHand(state, { now });
  return state;
}

function play(state: TableEngineState, decide: () => "fold" | "call" | "check") {
  for (let i = 0; i < 80 && state.street !== "showdown"; i++) {
    if (state.actingSeat === null) runPendingStep(state, { now });
    else applyAction(state, state.actingSeat, decide(), undefined, { now });
  }
}

const chips = (state: TableEngineState) => state.seats.reduce((sum, s) => sum + (s?.stack ?? 0), 0);

describe("Big blind with too few chips", () => {
  const cases: Array<[string, number, number, AnteType]> = [
    ["no ante", 5, 0, "none"],
    ["everyone's ante", 12, 5, "classic"],
    ["big blind ante", 27, 20, "bb_ante"],
    ["the ante takes the whole stack", 20, 20, "bb_ante"],
  ];
  for (const [name, stack, ante, anteType] of cases) {
    it(`still costs the others a full big blind: ${name}`, () => {
      const state = deal([1000, 1000, stack, 1000], ante, anteType);
      expect([state.dealerSeat, state.sbSeat, state.bbSeat]).toEqual([0, 1, 2]);
      expect(state.seats[2]!.status).toBe("all_in");
      runPendingStep(state, { now });
      expect(state.actingSeat).toBe(3);
      expect(getLegalActions(state, 3)).toMatchObject({ callAmount: 20, minBetOrRaiseTo: 40 });

      play(state, () => (getLegalActions(state, state.actingSeat!)!.canCheck ? "check" : "call"));
      expect(state.street).toBe("showdown");
      for (const i of [0, 1, 3]) expect(state.seats[i]!.totalCommittedThisHand).toBe(20);
      expect(chips(state)).toBe(3000 + stack);
    });
  }

  it("asks nothing more of a small blind who already covers the all-in", () => {
    const threeHanded = deal([1000, 1000, 5]);
    play(threeHanded, () => {
      expect(threeHanded.actingSeat).toBe(0);
      return "fold";
    });
    expect(threeHanded.street).toBe("showdown");
    expect(threeHanded.board).toHaveLength(5);
    expect(chips(threeHanded)).toBe(2005);

    const headsUp = deal([1000, 5]);
    play(headsUp, () => {
      throw new Error("nobody has to act");
    });
    expect(headsUp.board).toHaveLength(5);
    expect(chips(headsUp)).toBe(1005);
  });
});

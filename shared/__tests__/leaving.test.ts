import { describe, expect, it } from "vitest";
import {
  applyAction,
  createInitialTableState,
  getLegalActions,
  runPendingStep,
  seatPlayer,
  standUpSeat,
  startHand,
  type TableEngineState,
} from "../engine.ts";

const cb = { now: () => 1 };

function deal(stacks: number[]): TableEngineState {
  const state = createInitialTableState(
    "t",
    {
      name: "T", smallBlind: 10, bigBlind: 20, ante: 5, anteType: "classic",
      minBuyIn: 400, maxBuyIn: 5000, maxSeats: 6, turnTimerSeconds: 30,
      timeBankSeconds: 0, rabbitHuntEnabled: true, hasPassword: false,
    },
    "u0"
  );
  stacks.forEach((stack, i) => seatPlayer(state, i, `u${i}`, `P${i}`, null, stack, 0));
  startHand(state, cb);
  runPendingStep(state, cb);
  return state;
}
const act = (s: TableEngineState, seat: number, a: Parameters<typeof applyAction>[2], n?: number) => {
  applyAction(s, seat, a, n, cb);
  runPendingStep(s, cb);
};
const net = (s: TableEngineState) =>
  Object.values(s.ledger).reduce((sum, entry) => sum + entry.netChips, 0);
const pot = (s: TableEngineState) => s.pots.reduce((sum, p) => sum + p.amount, 0);

describe("Leaving during a hand", () => {
  it("keeps the leaver's bet in the pot", () => {
    const s = deal([1000, 1000, 1000]);
    act(s, 0, "raise", 200);
    act(s, 1, "call");
    act(s, 2, "call");
    const before = pot(s);
    standUpSeat(s, 0, 2);
    expect(pot(s)).toBe(before);
    while (s.street !== "showdown") act(s, s.actingSeat!, "check");
    expect(s.winners.reduce((sum, w) => sum + w.amount, 0)).toBe(before);
    expect(net(s)).toBe(0);
  });

  it("pays the last player when the bettor leaves", () => {
    const s = deal([1000, 1000]);
    act(s, 0, "raise", 200);
    standUpSeat(s, 0, 2);
    expect(s.street).toBe("showdown");
    expect(s.actingSeat).toBeNull();
    expect(s.winners).toMatchObject([{ userId: "u1", amount: 230 }]);
    expect(net(s)).toBe(0);
  });

  it("does not let an all-in player leave before the hand is decided", () => {
    const s = deal([300, 1000, 1000]);
    act(s, 0, "all_in");
    expect(() => standUpSeat(s, 0, 2)).toThrow(/all-in/i);
    expect(s.seats[0]).not.toBeNull();
    act(s, 1, "fold");
    act(s, 2, "fold");
    standUpSeat(s, 0, 3);
    expect(s.seats[0]).toBeNull();
    expect(net(s)).toBe(0);
  });

  it("never creates or destroys chips, whoever leaves and whenever", () => {
    let seed = 11;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 400; round++) {
      const s = deal(Array.from({ length: 2 + (round % 5) }, () => 100 + Math.floor(rand() * 1500)));
      let guard = 0;
      while (s.street !== "showdown") {
        expect(++guard).toBeLessThan(500);
        if (rand() < 0.12) {
          const seat = Math.floor(rand() * 6);
          if (s.seats[seat] && s.seats[seat]!.status !== "all_in") {
            try {
              standUpSeat(s, seat, 2);
            } catch (err) {
              expect(String(err)).toMatch(/all-in/);
            }
            continue;
          }
        }
        const seat = s.actingSeat!;
        const legal = getLegalActions(s, seat)!;
        const r = rand();
        if (r < 0.12) applyAction(s, seat, "all_in", undefined, cb);
        else if (r < 0.35 && (legal.canBet || legal.canRaise))
          applyAction(s, seat, legal.canBet ? "bet" : "raise", legal.minBetOrRaiseTo, cb);
        else if (r < 0.45 && legal.canFold) applyAction(s, seat, "fold", undefined, cb);
        else applyAction(s, seat, legal.canCheck ? "check" : "call", undefined, cb);
        if (rand() < 0.8 || s.actingSeat === null) runPendingStep(s, cb);
      }
      expect(net(s)).toBe(0);
    }
  });
});

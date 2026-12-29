import { describe, expect, it } from "vitest";
import {
  applyAction,
  createInitialTableState,
  freezeClock,
  getLegalActions,
  resumeClock,
  runPendingStep,
  seatPlayer,
  standUpSeat,
  startHand,
  type TableEngineState,
} from "../engine.ts";
import { dealDurationMs, nextHandDelaySeconds, normalizeGameSpeed } from "../pacing.ts";
import type { GameSpeed, HandHistoryRecord, TableConfig } from "../types.ts";

const TURN_MS = 30_000;

function makeTable(players: number, gameSpeed?: GameSpeed): TableEngineState {
  const config: TableConfig = {
    name: "Pacing",
    smallBlind: 10,
    bigBlind: 20,
    ante: 0,
    anteType: "none",
    minBuyIn: 400,
    maxBuyIn: 2000,
    maxSeats: 6,
    turnTimerSeconds: TURN_MS / 1000,
    timeBankSeconds: 60,
    nextHandDelaySeconds: 8,
    gameSpeed,
    rabbitHuntEnabled: true,
    hasPassword: false,
  };
  const state = createInitialTableState("t", config, "u0");
  for (let i = 0; i < players; i++) seatPlayer(state, i, `u${i}`, `P${i}`, null, 1000, 0);
  return state;
}

/** Plays the pause out exactly like the server alarm does. */
function finishPause(state: TableEngineState, onHandComplete?: (h: HandHistoryRecord) => void) {
  const at = state.stepDeadline!;
  expect(runPendingStep(state, { now: () => at, onHandComplete })).toBe(true);
  return at;
}

const totalChips = (state: TableEngineState) =>
  state.seats.reduce((sum, s) => sum + (s?.stack ?? 0), 0);

describe("Server-side pacing", () => {
  it("starts the first turn clock only after the cards are dealt", () => {
    const state = makeTable(3);
    startHand(state, { now: () => 1000 });
    expect(state.actingSeat).toBeNull();
    expect(state.turnDeadline).toBeNull();
    expect(state.stepDeadline).toBe(1000 + dealDurationMs(3, "normal"));

    const at = finishPause(state);
    expect(state.actingSeat).toBe(0);
    expect(state.turnDeadline).toBe(at + TURN_MS);
  });

  it("pauses between players and gives the next one a full clock", () => {
    const state = makeTable(3);
    startHand(state, { now: () => 0 });
    finishPause(state);

    applyAction(state, 0, "call", undefined, { now: () => 5000 });
    expect(state.stepDeadline).toBe(6000);
    expect(getLegalActions(state, 1)).toBeNull();
    expect(() => applyAction(state, 1, "call", undefined, { now: () => 5500 })).toThrow();

    finishPause(state);
    expect(state.actingSeat).toBe(1);
    expect(state.turnDeadline).toBe(6000 + TURN_MS);
  });

  it("keeps the final bets on the table before dealing the next street", () => {
    const state = makeTable(2);
    startHand(state, { now: () => 0 });
    finishPause(state);
    applyAction(state, 0, "raise", 60, { now: () => 5000 });
    finishPause(state);
    applyAction(state, 1, "call", undefined, { now: () => 8000 });

    expect(state.street).toBe("preflop");
    expect(state.board).toHaveLength(0);
    expect(state.seats[1]?.betThisStreet).toBe(60);
    expect(state.seats[1]?.lastActionLabel).toBe("Call 40");
    expect(state.stepDeadline).toBe(9500);

    finishPause(state);
    expect(state.board).toHaveLength(3);
    expect(state.seats[1]?.betThisStreet).toBe(0);
    expect(state.turnDeadline).toBe(9500 + TURN_MS);
  });

  it("scales pauses with the table speed and treats old tables as normal", () => {
    const pauseAfterCall = (speed?: GameSpeed) => {
      const state = makeTable(3, speed);
      startHand(state, { now: () => 0 });
      finishPause(state);
      applyAction(state, 0, "call", undefined, { now: () => 5000 });
      return state.stepDeadline! - 5000;
    };
    expect(pauseAfterCall("relaxed")).toBe(1500);
    expect(pauseAfterCall("normal")).toBe(1000);
    expect(pauseAfterCall("fast")).toBe(500);
    expect(pauseAfterCall(undefined)).toBe(1000);
    expect(normalizeGameSpeed("warp")).toBe("normal");
  });

  it("shows the last fold, then waits 5s after a fold win", () => {
    const hands: HandHistoryRecord[] = [];
    const state = makeTable(2);
    startHand(state, { now: () => 0 });
    finishPause(state);
    applyAction(state, 0, "fold", undefined, { now: () => 5000 });
    expect(state.street).toBe("preflop");
    expect(state.winners).toHaveLength(0);

    const at = finishPause(state, (h) => hands.push(h));
    expect(at).toBe(6000);
    expect(state.street).toBe("showdown");
    expect(state.showWindowDeadline).toBe(6000 + 5000);
    expect(hands).toHaveLength(1);
    expect(nextHandDelaySeconds(state.config, false)).toBe(8);
    expect(nextHandDelaySeconds({ nextHandDelaySeconds: 3 }, true)).toBe(3);
  });

  it("does not reveal an all-in runout until the pause is over", () => {
    const state = makeTable(2);
    startHand(state, { now: () => 0 });
    finishPause(state);
    applyAction(state, 0, "all_in", undefined, { now: () => 5000 });
    finishPause(state);
    applyAction(state, 1, "call", undefined, { now: () => 8000 });
    expect(state.board).toHaveLength(0);
    expect(state.seats[0]?.revealedCards).toBeNull();

    finishPause(state);
    expect(state.street).toBe("showdown");
    expect(state.board).toHaveLength(5);
    expect(totalChips(state)).toBe(2000);
  });

  it("freezes and resumes both pauses and turns", () => {
    const state = makeTable(3);
    startHand(state, { now: () => 0 });
    finishPause(state);
    applyAction(state, 0, "call", undefined, { now: () => 5000 });

    state.paused = true;
    freezeClock(state, 5000);
    expect(state.stepDeadline).toBeNull();
    state.paused = false;
    expect(resumeClock(state, 60_000)).toBe(true);
    expect(state.stepDeadline).toBe(61_000);

    finishPause(state);
    freezeClock(state, 71_000);
    expect(state.turnDeadline).toBeNull();
    expect(resumeClock(state, 100_000)).toBe(true);
    expect(state.turnDeadline).toBe(100_000 + TURN_MS - 10_000);
  });

  it("does not run a clock when a player acts while the table is paused", () => {
    const state = makeTable(3);
    startHand(state, { now: () => 0 });
    const t = finishPause(state);
    state.paused = true;
    freezeClock(state, t);
    applyAction(state, 0, "call", undefined, { now: () => t + 100 });
    expect(state.stepDeadline).toBeNull();
    state.paused = false;
    resumeClock(state, 50_000);
    expect(state.stepDeadline).toBe(51_000);
  });

  it("moves on safely when a player stands up during a pause", () => {
    // The player about to act leaves
    const next = makeTable(3);
    startHand(next, { now: () => 0 });
    finishPause(next);
    applyAction(next, 0, "call", undefined, { now: () => 5000 });
    standUpSeat(next, 1, 5200);
    expect(next.seats[1]).toBeNull();
    expect(next.pendingStep).toBeNull();
    expect(next.actingSeat).toBe(2);

    // The player about to win by fold leaves: they are paid first
    const hands: HandHistoryRecord[] = [];
    const win = makeTable(2);
    startHand(win, { now: () => 0 });
    finishPause(win);
    applyAction(win, 0, "fold", undefined, { now: () => 5000 });
    standUpSeat(win, 1, 5200, "stood up", { onHandComplete: (h) => hands.push(h) });
    expect(win.ledger.u1.totalBuyOut).toBe(1010);
    expect(hands).toHaveLength(1);
  });

  it("plays whole hands with random actions without getting stuck or losing chips", () => {
    let seed = 7;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let round = 0; round < 300; round++) {
      const state = makeTable(2 + (round % 5));
      const chips = totalChips(state);
      startHand(state, { now: () => 0 });
      let steps = 0;
      while (state.street !== "showdown") {
        expect(++steps).toBeLessThan(500);
        if (state.pendingStep) {
          expect(state.actingSeat).toBeNull();
          finishPause(state);
          continue;
        }
        const seat = state.actingSeat!;
        const legal = getLegalActions(state, seat)!;
        const r = rand();
        const cb = { now: () => state.turnDeadline! - 1000 };
        if (r < 0.1) applyAction(state, seat, "all_in", undefined, cb);
        else if (r < 0.3 && (legal.canBet || legal.canRaise))
          applyAction(state, seat, legal.canBet ? "bet" : "raise", legal.minBetOrRaiseTo, cb);
        else if (r < 0.45 && legal.canFold) applyAction(state, seat, "fold", undefined, cb);
        else applyAction(state, seat, legal.canCheck ? "check" : "call", undefined, cb);
      }
      expect(totalChips(state)).toBe(chips);
    }
  });
});

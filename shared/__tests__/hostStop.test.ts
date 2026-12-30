import { describe, expect, it } from "vitest";
import {
  applyAction,
  canStartHand,
  createInitialTableState,
  freezeClock,
  requestEndTable,
  requestPause,
  resumeClock,
  runPendingStep,
  seatPlayer,
  startHand,
  type TableEngineState,
} from "../engine.ts";

function runningHand(): TableEngineState {
  const state = createInitialTableState(
    "t",
    {
      name: "Stop", smallBlind: 10, bigBlind: 20, ante: 0, anteType: "none",
      minBuyIn: 400, maxBuyIn: 2000, maxSeats: 6, turnTimerSeconds: 30,
      timeBankSeconds: 0, rabbitHuntEnabled: true, hasPassword: false,
    },
    "u0"
  );
  for (let i = 0; i < 2; i++) seatPlayer(state, i, `u${i}`, `P${i}`, null, 1000, 0);
  startHand(state, { now: () => 0 });
  runPendingStep(state, { now: () => 1000 });
  return state;
}

function foldOut(state: TableEngineState, onHandComplete = () => {}) {
  applyAction(state, state.actingSeat!, "fold", undefined, { now: () => 2000 });
  runPendingStep(state, { now: () => 3000, onHandComplete });
}

describe("Host pause", () => {
  it("lets the running hand finish, then holds the next one", () => {
    const state = runningHand();
    requestPause(state, 1500);
    expect(state.paused).toBe(false);
    expect(state.turnDeadline).not.toBeNull();

    foldOut(state);
    expect(state.street).toBe("showdown");
    expect(state.paused).toBe(true);
    expect(state.pauseAfterHand).toBe(false);
    expect(state.showWindowDeadline).toBeNull();
    expect(canStartHand(state)).toBe(false);

    state.paused = false;
    expect(resumeClock(state, 50_000)).toBe(true);
    expect(state.showWindowDeadline).toBeGreaterThan(50_000);
  });

  it("pauses at once between hands", () => {
    const state = runningHand();
    foldOut(state);
    requestPause(state, 3500);
    expect(state.paused).toBe(true);
    expect(state.showWindowDeadline).toBeNull();
  });
});

describe("Host ends the table", () => {
  it("waits for the running hand and is already ended when the hand is saved", () => {
    const state = runningHand();
    requestPause(state, 1400);
    requestEndTable(state, 1500);
    expect(state.endedByHost).toBeFalsy();

    let endedWhenSaved: boolean | undefined;
    foldOut(state, () => {
      endedWhenSaved = state.endedByHost;
    });
    expect(endedWhenSaved).toBe(true);
    expect(state.paused).toBe(false);
    expect(state.gameStarted).toBe(false);
    expect(state.showWindowDeadline).toBeNull();
    expect(state.ledger.u0.netChips + state.ledger.u1.netChips).toBe(0);
    expect(state.ledger.u0.currentStack + state.ledger.u1.currentStack).toBe(2000);
  });

  it("ends at once between hands", () => {
    const state = runningHand();
    foldOut(state);
    requestEndTable(state, 3500);
    expect(state.endedByHost).toBe(true);
  });

  it("can be called off while the hand is running", () => {
    const state = runningHand();
    requestEndTable(state, 1500);
    state.endAfterHand = false;
    foldOut(state);
    expect(state.endedByHost).toBeFalsy();
    expect(canStartHand(state)).toBe(true);
  });

  it("wakes up a hand that was frozen in the middle", () => {
    const state = runningHand();
    state.paused = true;
    freezeClock(state, 1500);
    requestEndTable(state, 9000);
    expect(state.paused).toBe(false);
    expect(state.turnDeadline).toBeGreaterThan(9000);
  });
});

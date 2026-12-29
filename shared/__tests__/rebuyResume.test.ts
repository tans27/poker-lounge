import { describe, expect, it } from "vitest";
import {
  applyAction,
  applyBustedRebuy,
  canStartHand,
  createInitialTableState,
  resumeGameIfReady,
  runPendingStep,
  seatPlayer,
  startHand,
} from "../engine.ts";

const cb = { now: () => 1_000 };

function newTable() {
  const state = createInitialTableState(
    "t",
    {
      name: "T", smallBlind: 10, bigBlind: 20, ante: 0, anteType: "none",
      minBuyIn: 400, maxBuyIn: 2000, maxSeats: 2, turnTimerSeconds: 30,
      timeBankSeconds: 0, rabbitHuntEnabled: false, hasPassword: false,
    },
    "host"
  );
  seatPlayer(state, 0, "host", "Host", null, 400, 0);
  seatPlayer(state, 1, "guest", "Guest", null, 400, 0);
  return state;
}

describe("going on after a two-player game stopped", () => {
  it("continues after the loser of an all-in rebuys", () => {
    const state = newTable();
    // Two equal hands split the pot: play until somebody is out
    for (let i = 0; i < 50 && state.seats.every((s) => s!.stack > 0); i++) {
      startHand(state, cb);
      while (state.street !== "showdown") {
        if (state.pendingStep) runPendingStep(state, cb);
        else applyAction(state, state.actingSeat!, "all_in", undefined, cb);
      }
    }
    const loser = state.seats.find((s) => s!.stack === 0)!;
    expect(state.gameStarted).toBe(false);

    applyBustedRebuy(state, loser.userId, 400, 2_000);
    expect(canStartHand(state)).toBe(true);
    expect(startHand(state, cb)).toBe(true);
  });

  it("never starts a game the host has not started, or with one player", () => {
    const state = newTable();
    resumeGameIfReady(state);
    expect(state.gameStarted).toBe(false);
    state.handNumber = 3;
    state.seats[1]!.sittingOut = true;
    resumeGameIfReady(state);
    expect(state.gameStarted).toBe(false);
    state.seats[1]!.sittingOut = false;
    resumeGameIfReady(state);
    expect(state.gameStarted).toBe(true);
  });
});

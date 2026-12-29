import { expect, it } from "vitest";
import {
  applyAction,
  createInitialTableState,
  runPendingStep,
  sanitizeStateForViewer,
  seatPlayer,
  startHand,
} from "../../../shared/engine.ts";
import { hideUnrevealed } from "../hideUnrevealed.ts";

it("leaves no trace of an all-in result until it has been revealed", () => {
  const state = createInitialTableState(
    "t",
    {
      name: "T", smallBlind: 10, bigBlind: 20, ante: 0, anteType: "none",
      minBuyIn: 400, maxBuyIn: 2000, maxSeats: 6, turnTimerSeconds: 30,
      timeBankSeconds: 0, rabbitHuntEnabled: true, hasPassword: false,
    },
    "u0"
  );
  seatPlayer(state, 0, "u0", "Alice", null, 1000, 0);
  seatPlayer(state, 1, "u1", "Bob", null, 1000, 0);
  const cb = { now: () => 1 };
  startHand(state, cb);
  runPendingStep(state, cb);
  applyAction(state, 0, "all_in", undefined, cb);
  runPendingStep(state, cb);
  applyAction(state, 1, "call", undefined, cb);
  runPendingStep(state, cb);

  const table = sanitizeStateForViewer(state, "u0");
  expect(table.winners.length).toBeGreaterThan(0);

  const view = hideUnrevealed(table, new Set(["1:0", "1:1"]), 3);
  expect(view.winners).toEqual([]);
  expect(view.board).toHaveLength(3);
  expect(view.seats[1]?.visibleCards).toEqual([null, null]);
  expect(view.seats.slice(0, 2).map((s) => s?.stack)).toEqual([0, 0]);
  expect(view.ledger.map((l) => l.currentStack)).toEqual([0, 0]);
  const log = view.recentLog.map((l) => l.text).join("\n");
  expect(log).toContain("Flop:");
  expect(log).not.toMatch(/Turn:|River:|won/);
});

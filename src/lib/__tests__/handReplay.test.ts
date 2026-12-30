import { describe, expect, it } from "vitest";
import {
  applyAction,
  createInitialTableState,
  getLegalActions,
  runPendingStep,
  seatPlayer,
  startHand,
} from "../../../shared/engine.ts";
import type { HandHistoryRecord } from "../../../shared/types.ts";
import { computeEquity, getAllInHands, getReplayHands } from "../equity.ts";
import { buildReplay, canReplay } from "../handReplay.ts";

let seed = 5;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function playRandomHand(players: number) {
  const state = createInitialTableState(
    "t",
    {
      name: "T", smallBlind: 10, bigBlind: 20, ante: 5, anteType: "classic",
      minBuyIn: 400, maxBuyIn: 5000, maxSeats: 6, turnTimerSeconds: 30,
      timeBankSeconds: 0, rabbitHuntEnabled: true, hasPassword: false,
    },
    "u0"
  );
  for (let i = 0; i < players; i++) {
    seatPlayer(state, i, `u${i}`, `P${i}`, null, 200 + Math.floor(rand() * 1500), 0);
  }
  let record: HandHistoryRecord | null = null;
  const cb = { now: () => 1, onHandComplete: (h: HandHistoryRecord) => (record = h) };
  startHand(state, cb);
  while (state.street !== "showdown") {
    if (runPendingStep(state, cb)) continue;
    const seat = state.actingSeat!;
    const legal = getLegalActions(state, seat)!;
    const r = rand();
    if (r < 0.1) applyAction(state, seat, "all_in", undefined, cb);
    else if (r < 0.35 && (legal.canBet || legal.canRaise))
      applyAction(state, seat, legal.canBet ? "bet" : "raise", legal.minBetOrRaiseTo, cb);
    else if (r < 0.45 && legal.canFold) applyAction(state, seat, "fold", undefined, cb);
    else applyAction(state, seat, legal.canCheck ? "check" : "call", undefined, cb);
  }
  return { state, record: record! as HandHistoryRecord };
}

describe("hand replay", () => {
  it("ends exactly where the real hand ended, and never loses a chip on the way", () => {
    for (let round = 0; round < 200; round++) {
      const { state, record } = playRandomHand(2 + (round % 5));
      const frames = buildReplay(record);
      const total = record.players!.reduce((sum, p) => sum + p.startStack, 0);
      for (const { table } of frames.slice(0, -1)) {
        const stacks = table.seats.reduce((sum, s) => sum + (s?.stack ?? 0), 0);
        expect(stacks + (table.pots[0]?.amount ?? 0)).toBe(total);
      }
      const end = frames.at(-1)!.table;
      expect(end.board).toEqual(state.board);
      expect(end.seats.every((s) => !s?.betThisStreet)).toBe(true);
      expect(end.seats.map((s) => s?.stack)).toEqual(state.seats.map((s) => s?.stack));
    }
  });

  it("only contains hole cards that were shown at showdown", () => {
    for (let round = 0; round < 60; round++) {
      const { state, record } = playRandomHand(4);
      for (const p of record.players!) {
        const seat = state.seats[p.seatIndex]!;
        const shown = state.uncontestedWinnerSeat === null && seat.status !== "folded";
        expect(Boolean(p.cards)).toBe(shown);
      }
    }
  });

  it("skips hands saved before replay existed", () => {
    const { record } = playRandomHand(3);
    expect(canReplay({ ...record, players: undefined })).toBe(false);
    expect(buildReplay({ ...record, players: undefined })).toEqual([]);
  });

  it("shows the odds of every shown hand at every step, from the blinds to the result", () => {
    let showdowns = 0;
    for (let round = 0; round < 60; round++) {
      const { record } = playRandomHand(2 + (round % 3));
      const shown = record.players!.filter((p) => p.cards).map((p) => p.seatIndex);
      const frames = buildReplay(record);
      if (shown.length < 2) {
        expect(frames.every((f) => getReplayHands(f.table) === null)).toBe(true);
        continue;
      }
      showdowns++;
      for (const { caption, table } of frames) {
        expect(getReplayHands(table)?.seats).toEqual(shown);
        if (caption === "All-In") expect(getAllInHands(table)).not.toBeNull();
      }
      // With the full board the best hand has it all, or an equal part of it
      const { seats, hands } = getReplayHands(frames.at(-1)!.table)!;
      const odds = computeEquity(hands, record.board);
      const best = seats.filter((_, i) => odds[i] > 0);
      expect(odds.filter((o) => o > 0).every((o) => o === 1 / best.length)).toBe(true);
      expect(best.every((seat) => record.winners.some((w) => w.seatIndex === seat))).toBe(true);
    }
    expect(showdowns).toBeGreaterThan(20);
  });
});

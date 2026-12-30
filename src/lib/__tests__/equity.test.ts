import { describe, expect, it } from "vitest";
import { createDeck } from "../../../shared/cards.ts";
import { evaluateHand } from "../../../shared/evaluator.ts";
import type { Card, PublicTableState, Rank, Suit } from "../../../shared/types.ts";
import { computeEquity, formatEquity, getAllInHands, score7 } from "../equity.ts";

const cards = (text: string): Card[] =>
  text.split(" ").filter(Boolean).map((c) => ({
    rank: ("23456789TJQKA".indexOf(c[0]) + 2) as Rank,
    suit: c[1] as Suit,
  }));
const ints = (hand: Card[]) => hand.map((c) => (c.rank - 2) * 4 + "shdc".indexOf(c.suit));

describe("score7", () => {
  it("orders hands exactly like the evaluator that pays the pots", () => {
    const deck = createDeck();
    let seed = 7;
    const deal = () => {
      const d = [...deck];
      return Array.from({ length: 9 }, (_, i) => {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
        const j = i + (seed >>> 8) % (d.length - i);
        [d[i], d[j]] = [d[j], d[i]];
        return d[i];
      });
    };
    for (let i = 0; i < 4000; i++) {
      const c = deal();
      const a = [...c.slice(0, 5), c[5], c[6]];
      const b = [...c.slice(0, 5), c[7], c[8]];
      expect(Math.sign(score7(ints(a)) - score7(ints(b)))).toBe(
        Math.sign(evaluateHand(a).score - evaluateHand(b).score)
      );
    }
  });

  it("knows the rare hands", () => {
    const order = [
      "As Kd 9h 7c 5s 3d 2h", "As Ad 9h 7c 5s 3d 2h", "As Ad 9h 9c 5s 5d 2h", "As Ad Ah 9c 5s 3d 2h",
      "As 2d 3h 4c 5s Kd Kh", "2s 3d 4h 5c 6s Ad Kh", "As 9s 7s 5s 3s Kd Kh", "3s 3d 3h 2c 2s 2d Kh",
      "As Ad Ah Ac 5s 5d 5h", "As 2s 3s 4s 5s Kd Kh", "Ts Js Qs Ks As Ad Ah",
    ].map((h) => score7(ints(cards(h))));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(order).size).toBe(order.length);
  });
});

describe("computeEquity", () => {
  it("matches known odds before the flop", () => {
    const [aces, kings] = computeEquity([cards("As Ah"), cards("Kd Kc")], []);
    expect(aces).toBeGreaterThan(0.805);
    expect(aces).toBeLessThan(0.835);
    expect(aces + kings).toBeCloseTo(1);
    const [ak, queens] = computeEquity([cards("As Ks"), cards("Qd Qh")], []);
    expect(ak).toBeCloseTo(0.46, 1);
    expect(queens).toBeGreaterThan(ak);
  });

  it("is exact on the turn", () => {
    // Nine hearts complete the flush, out of 44 unseen cards
    const [, draw] = computeEquity([cards("As Ad"), cards("Kh Qh")], cards("2h 7h 9c 3s"));
    expect(draw).toBeCloseTo(9 / 44, 10);
  });

  it("splits ties and gives the same answer twice", () => {
    const same = computeEquity([cards("As Kd"), cards("Ah Kc")], cards("Qs Jh Td"));
    expect(same[0]).toBeCloseTo(0.5, 1);
    const hands = [cards("7s 2d"), cards("Jh Tc"), cards("5c 5d")];
    expect(computeEquity(hands, [])).toEqual(computeEquity(hands, []));
  });

  it("never rounds to a false 0% or 100%", () => {
    expect([0, 0.002, 0.5, 0.996, 1].map(formatEquity)).toEqual(["0%", "<1%", "50%", ">99%", "100%"]);
  });
});

describe("getAllInHands", () => {
  const seat = (seatIndex: number, status: string, visible: (Card | null)[] | null) =>
    ({ seatIndex, status, visibleCards: visible }) as never;
  const table = (over: object) =>
    ({ actingSeat: null, board: [], winners: [], seats: [], ...over }) as unknown as PublicTableState;
  const a = seat(0, "all_in", cards("As Ah"));
  const b = seat(2, "active", cards("Kd Kc"));

  it("needs every live hand face up and the betting closed", () => {
    expect(getAllInHands(table({ seats: [a, null, b, seat(3, "folded", null)] }))?.seats).toEqual([0, 2]);
    expect(getAllInHands(table({ seats: [a, seat(1, "all_in", [cards("2s")[0], null])] }))).toBeNull();
    expect(getAllInHands(table({ seats: [a, b], actingSeat: 2 }))).toBeNull();
    // Two players with chips left: their cards are down until the showdown
    expect(getAllInHands(table({ seats: [a, b, seat(4, "active", null)] }))).toBeNull();
    expect(getAllInHands(table({ seats: [a, b, seat(4, "active", cards("2s 2d"))] }))?.seats).toEqual([0, 2, 4]);
    expect(getAllInHands(table({ seats: [a, seat(1, "folded", null)] }))).toBeNull();
  });

  it("keeps the odds through the river and the result", () => {
    const over = table({ seats: [a, null, b], board: cards("2s 3d 4c 9h Ts"), winners: [{ seatIndex: 0 }] });
    const known = getAllInHands(over)!;
    expect(known.seats).toEqual([0, 2]);
    expect(computeEquity(known.hands, over.board)).toEqual([1, 0]);
  });
});

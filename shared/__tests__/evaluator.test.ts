import { describe, expect, it } from "vitest";
import { evaluateHand, evaluateLiveHand, HandCategory } from "../evaluator.ts";
import type { Card } from "../types.ts";

const c = (rank: Card["rank"], suit: Card["suit"]): Card => ({ rank, suit });

describe("Hand Evaluator", () => {
  it("detects Royal Flush and Straight Flush", () => {
    const royal = evaluateHand([
      c(14, "s"),
      c(13, "s"),
      c(12, "s"),
      c(11, "s"),
      c(10, "s"),
      c(2, "h"),
      c(3, "d"),
    ]);
    expect(royal.category).toBe(HandCategory.StraightFlush);
    expect(royal.categoryName).toBe("Royal Flush");

    const wheelSf = evaluateHand([
      c(14, "h"),
      c(2, "h"),
      c(3, "h"),
      c(4, "h"),
      c(5, "h"),
      c(13, "c"),
      c(12, "d"),
    ]);
    expect(wheelSf.category).toBe(HandCategory.StraightFlush);
    expect(royal.score).toBeGreaterThan(wheelSf.score);
  });

  it("ranks Four of a Kind, Full House, Flush, Straight, Trips, Two Pair, One Pair, High Card", () => {
    const quads = evaluateHand([c(9, "s"), c(9, "h"), c(9, "d"), c(9, "c"), c(14, "s"), c(2, "h"), c(3, "c")]);
    const boat = evaluateHand([c(13, "s"), c(13, "h"), c(13, "d"), c(10, "c"), c(10, "s"), c(2, "h"), c(3, "c")]);
    const flush = evaluateHand([c(14, "d"), c(11, "d"), c(8, "d"), c(4, "d"), c(2, "d"), c(13, "s"), c(12, "c")]);
    const straight = evaluateHand([c(14, "s"), c(2, "d"), c(3, "c"), c(4, "h"), c(5, "s"), c(10, "c"), c(11, "d")]);
    const trips = evaluateHand([c(7, "s"), c(7, "h"), c(7, "d"), c(14, "c"), c(12, "s"), c(4, "h"), c(2, "d")]);
    const twoPair = evaluateHand([c(14, "s"), c(14, "h"), c(8, "d"), c(8, "c"), c(13, "s"), c(4, "h"), c(2, "d")]);
    const onePair = evaluateHand([c(10, "s"), c(10, "h"), c(14, "d"), c(13, "c"), c(9, "s"), c(4, "h"), c(2, "d")]);
    const highCard = evaluateHand([c(14, "s"), c(12, "h"), c(10, "d"), c(8, "c"), c(6, "s"), c(4, "h"), c(2, "d")]);

    expect(quads.category).toBe(HandCategory.FourOfAKind);
    expect(boat.category).toBe(HandCategory.FullHouse);
    expect(flush.category).toBe(HandCategory.Flush);
    expect(straight.category).toBe(HandCategory.Straight);
    expect(trips.category).toBe(HandCategory.ThreeOfAKind);
    expect(twoPair.category).toBe(HandCategory.TwoPair);
    expect(onePair.category).toBe(HandCategory.OnePair);
    expect(highCard.category).toBe(HandCategory.HighCard);

    expect(quads.score).toBeGreaterThan(boat.score);
    expect(boat.score).toBeGreaterThan(flush.score);
    expect(flush.score).toBeGreaterThan(straight.score);
    expect(straight.score).toBeGreaterThan(trips.score);
    expect(trips.score).toBeGreaterThan(twoPair.score);
    expect(twoPair.score).toBeGreaterThan(onePair.score);
    expect(onePair.score).toBeGreaterThan(highCard.score);
  });

  it("handles kicker ties properly (chopped pot on board)", () => {
    const board = [c(14, "s"), c(13, "h"), c(12, "d"), c(11, "c"), c(10, "s")];
    const p1 = evaluateHand([c(2, "h"), c(3, "d"), ...board]);
    const p2 = evaluateHand([c(4, "c"), c(5, "h"), ...board]);
    expect(p1.score).toBe(p2.score);
  });

  it("evaluates live hand strength preflop and postflop across all made-hand categories", () => {
    expect(evaluateLiveHand([c(14, "s")], [])).toBeNull();

    const pocketPair = evaluateLiveHand([c(13, "s"), c(13, "h")], []);
    expect(pocketPair).toEqual({
      category: HandCategory.OnePair,
      categoryName: "Pocket Pair",
      detail: "Pair of Ks",
      tier: "strong",
    });

    const preflopHigh = evaluateLiveHand([c(14, "s"), c(12, "h")], []);
    expect(preflopHigh).toEqual({
      category: HandCategory.HighCard,
      categoryName: "High Card",
      detail: "A High",
      tier: "low",
    });

    const flopOnePair = evaluateLiveHand(
      [c(14, "s"), c(11, "h")],
      [c(11, "d"), c(7, "c"), c(2, "s")]
    );
    expect(flopOnePair?.categoryName).toBe("One Pair");
    expect(flopOnePair?.tier).toBe("medium");

    const flopTwoPair = evaluateLiveHand(
      [c(12, "s"), c(8, "h")],
      [c(12, "d"), c(8, "c"), c(2, "s")]
    );
    expect(flopTwoPair?.categoryName).toBe("Two Pair");
    expect(flopTwoPair?.tier).toBe("strong");

    const flopTrips = evaluateLiveHand(
      [c(9, "s"), c(9, "h")],
      [c(9, "d"), c(4, "c"), c(2, "s")]
    );
    expect(flopTrips?.categoryName).toBe("Three of a Kind");
    expect(flopTrips?.tier).toBe("strong");

    const turnStraight = evaluateLiveHand(
      [c(9, "s"), c(10, "h")],
      [c(6, "d"), c(7, "c"), c(8, "s"), c(2, "d")]
    );
    expect(turnStraight?.categoryName).toBe("Straight");
    expect(turnStraight?.tier).toBe("monster");

    const turnFlush = evaluateLiveHand(
      [c(14, "h"), c(9, "h")],
      [c(12, "h"), c(6, "h"), c(2, "h"), c(3, "c")]
    );
    expect(turnFlush?.categoryName).toBe("Flush");
    expect(turnFlush?.tier).toBe("monster");

    const riverFullHouse = evaluateLiveHand(
      [c(14, "s"), c(14, "h")],
      [c(14, "d"), c(13, "c"), c(13, "s"), c(4, "h"), c(2, "d")]
    );
    expect(riverFullHouse?.categoryName).toBe("Full House");
    expect(riverFullHouse?.tier).toBe("monster");

    const riverQuads = evaluateLiveHand(
      [c(7, "s"), c(7, "h")],
      [c(7, "d"), c(7, "c"), c(14, "s"), c(4, "h"), c(2, "d")]
    );
    expect(riverQuads?.categoryName).toBe("Four of a Kind");
    expect(riverQuads?.tier).toBe("monster");

    const riverStraightFlush = evaluateLiveHand(
      [c(9, "d"), c(8, "d")],
      [c(7, "d"), c(6, "d"), c(5, "d"), c(14, "c"), c(2, "s")]
    );
    expect(riverStraightFlush?.categoryName).toBe("Straight Flush");
    expect(riverStraightFlush?.tier).toBe("monster");

    const riverRoyal = evaluateLiveHand(
      [c(14, "s"), c(13, "s")],
      [c(12, "s"), c(11, "s"), c(10, "s"), c(3, "h"), c(2, "d")]
    );
    expect(riverRoyal?.categoryName).toBe("Royal Flush");
    expect(riverRoyal?.detail).toBe("Royal Flush");
    expect(riverRoyal?.tier).toBe("monster");
  });
});

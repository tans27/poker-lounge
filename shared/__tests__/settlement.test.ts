import { describe, expect, it } from "vitest";
import { computeMinimalTransfers } from "../settlement.ts";

describe("Minimal Settlement Calculator", () => {
  it("minimizes peer-to-peer transfers to clear club balances", () => {
    const transfers = computeMinimalTransfers([
      { userId: "u1", displayName: "Alice", net: 500 },
      { userId: "u2", displayName: "Bob", net: -300 },
      { userId: "u3", displayName: "Charlie", net: -200 },
      { userId: "u4", displayName: "Dan", net: 0 },
    ]);

    expect(transfers).toEqual([
      {
        fromUserId: "u2",
        fromDisplayName: "Bob",
        toUserId: "u1",
        toDisplayName: "Alice",
        amount: 300,
      },
      {
        fromUserId: "u3",
        fromDisplayName: "Charlie",
        toUserId: "u1",
        toDisplayName: "Alice",
        amount: 200,
      },
    ]);
  });
});

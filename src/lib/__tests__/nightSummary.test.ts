import { describe, expect, it } from "vitest";
import { avatarEmoji, avatarImagePath, cleanAvatar, isJpeg } from "../../../shared/avatar.ts";
import type { HandHistoryRecord, PublicTableState } from "../../../shared/types.ts";
import { buildNightSummary } from "../nightSummary.ts";

const entry = (userId: string, buyIn: number, stack: number, out = 0, hands = 20, vpip = 5) => ({
  userId, displayName: userId.toUpperCase(), totalBuyIn: buyIn, totalBuyOut: out, currentStack: stack,
  netChips: stack + out - buyIn, handsPlayed: hands, vpipHands: vpip, pfrHands: 0,
});
const seat = (userId: string, committed: number) => ({ userId, totalCommittedThisHand: committed, avatarUrl: null });
const table = (over: object) =>
  ({ street: "showdown", handNumber: 20, seats: [], ledger: [], ...over }) as unknown as PublicTableState;
const hand = (potTotal: number, ...ids: string[]) =>
  ({ potTotal, winners: ids.map((id) => ({ userId: id, displayName: id.toUpperCase(), amount: 1 })) }) as HandHistoryRecord;

describe("buildNightSummary", () => {
  it("ranks players and settles everyone, including those who left", () => {
    const s = buildNightSummary(
      table({ ledger: [entry("a", 1000, 400), entry("b", 1000, 2100), entry("c", 1000, 0, 500)] }),
      []
    );
    expect(s.rows.map((r) => [r.userId, r.net])).toEqual([["b", 1100], ["c", -500], ["a", -600]]);
    expect(s.transfers.reduce((n, x) => n + x.amount, 0)).toBe(1100);
    expect(s.transfers.every((x) => x.toUserId === "b")).toBe(true);
  });

  it("does not count chips in a running pot as lost", () => {
    const s = buildNightSummary(
      table({
        street: "flop",
        seats: [seat("a", 300), seat("b", 300), null],
        ledger: [entry("a", 1000, 700), entry("b", 1000, 700)],
      }),
      []
    );
    expect(s.rows.map((r) => r.net)).toEqual([0, 0]);
    expect(s.transfers).toEqual([]);
    expect(s.handRunning).toBe(true);
  });

  it("finds the highlights and ignores players with few hands", () => {
    const s = buildNightSummary(
      table({ ledger: [entry("a", 100, 100, 0, 20, 12), entry("b", 100, 100, 0, 3, 3)] }),
      [hand(50, "a"), hand(900, "b"), hand(80, "a", "b"), hand(20, "a")]
    );
    expect(s.biggestPot).toMatchObject({ names: "B", amount: 900 });
    expect(s.mostWins).toEqual({ name: "A", count: 3 });
    expect(s.boldest).toEqual({ name: "A", percent: 60 });
  });
});

describe("avatars", () => {
  it("only accepts the offered pictures", () => {
    expect(cleanAvatar("emoji:🦊")).toBe("emoji:🦊");
    expect(cleanAvatar("letter")).toBe("letter");
    expect(cleanAvatar("https://example.com/x.png")).toBeUndefined();
    expect(cleanAvatar("emoji:<b>")).toBeUndefined();
    expect(avatarEmoji(null)).toBeNull();
  });

  it("accepts uploaded photos only by their id", () => {
    const photo = "image:0b0e7c1a-1111-4222-8333-444455556666";
    expect(cleanAvatar(photo)).toBe(photo);
    expect(avatarImagePath(photo)).toBe("/api/avatars/0b0e7c1a-1111-4222-8333-444455556666");
    expect(cleanAvatar("image:../../profile")).toBeUndefined();
    expect(avatarImagePath("emoji:🦊")).toBeNull();
    expect(isJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(isJpeg(new TextEncoder().encode("<svg>"))).toBe(false);
  });
});

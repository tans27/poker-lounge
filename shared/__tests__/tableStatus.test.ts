import { describe, expect, it } from "vitest";
import {
  computeTableLifecycleStatus,
  TABLE_IDLE_MS,
  TABLE_INACTIVE_MS,
} from "../tableStatus.ts";

describe("Table Lifecycle Status", () => {
  const base = 1_700_000_000_000;

  it("stays active when players are connected or table has been empty for <= 5 minutes", () => {
    expect(
      computeTableLifecycleStatus(
        {
          status: "active",
          createdAt: base,
          lastActivityAt: base,
          emptySince: null,
          connectedCount: 2,
          seatedCount: 2,
        },
        base + TABLE_IDLE_MS + 60_000
      )
    ).toBe("active");

    expect(
      computeTableLifecycleStatus(
        {
          status: "active",
          createdAt: base,
          lastActivityAt: base,
          emptySince: base,
          connectedCount: 0,
          seatedCount: 0,
        },
        base + TABLE_IDLE_MS
      )
    ).toBe("active");
  });

  it("transitions to idle when empty for more than 5 minutes", () => {
    expect(
      computeTableLifecycleStatus(
        {
          status: "active",
          createdAt: base,
          lastActivityAt: base,
          emptySince: base,
          connectedCount: 0,
          seatedCount: 0,
        },
        base + TABLE_IDLE_MS + 1
      )
    ).toBe("idle");
  });

  it("transitions to inactive after more than 24 hours without any activity", () => {
    expect(
      computeTableLifecycleStatus(
        {
          status: "idle",
          createdAt: base,
          lastActivityAt: base,
          emptySince: base,
          connectedCount: 0,
          seatedCount: 0,
        },
        base + TABLE_INACTIVE_MS + 1
      )
    ).toBe("inactive");
  });

  it("treats explicit closed or inactive status as inactive immediately", () => {
    expect(
      computeTableLifecycleStatus(
        {
          status: "closed",
          createdAt: base,
          lastActivityAt: base,
          connectedCount: 3,
          seatedCount: 3,
        },
        base
      )
    ).toBe("inactive");
  });
});

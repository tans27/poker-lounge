import { describe, expect, it } from "vitest";
import { anteForType } from "../anteTypes.ts";

describe("anteForType", () => {
  it("keeps the amount and the type in step", () => {
    expect(anteForType("none", "50", "100")).toBe("0");
    expect(anteForType("bb_ante", "0", "100")).toBe("100");
    expect(anteForType("classic", "0", "100")).toBe("10");
    expect(anteForType("classic", "", "5")).toBe("1");
    expect(anteForType("classic", "25", "100")).toBe("25");
  });
});

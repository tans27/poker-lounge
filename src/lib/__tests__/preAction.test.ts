import { describe, expect, it } from "vitest";
import type { LegalActions, PublicTableState } from "../../../shared/types.ts";
import { getAmountToCall, isPreActionValid, resolvePreAction, type PreAction } from "../preAction.ts";

const table = (currentBet: number, over: Partial<PublicTableState> = {}) =>
  ({
    handNumber: 3,
    street: "flop",
    currentBet,
    seats: [{ userId: "me", stack: 500, betThisStreet: 20 }],
    ...over,
  }) as unknown as PublicTableState;
const legal = (callAmount: number) =>
  ({ canFold: callAmount > 0, canCheck: callAmount === 0, canCall: callAmount > 0, callAmount }) as LegalActions;
const pre = (type: PreAction["type"], toCall: number): PreAction => ({
  type, toCall, handNumber: 3, street: "flop",
});

describe("pre-actions", () => {
  it("cancels a call or check when someone raises", () => {
    expect(getAmountToCall(table(60), "me")).toBe(40);
    expect(isPreActionValid(pre("call", 40), table(60), "me")).toBe(true);
    expect(isPreActionValid(pre("call", 40), table(200), "me")).toBe(false);
    expect(isPreActionValid(pre("call", 0), table(60), "me")).toBe(false);
    expect(resolvePreAction(pre("call", 40), legal(180))).toBeNull();
  });

  it("keeps a fold through raises but checks when it is free", () => {
    expect(isPreActionValid(pre("fold", 0), table(200), "me")).toBe(true);
    expect(resolvePreAction(pre("fold", 0), legal(180))).toBe("fold");
    expect(resolvePreAction(pre("fold", 0), legal(0))).toBe("check");
  });

  it("never carries over to another street or hand", () => {
    expect(isPreActionValid(pre("fold", 0), table(20, { street: "turn" }), "me")).toBe(false);
    expect(isPreActionValid(pre("fold", 0), table(20, { handNumber: 4 }), "me")).toBe(false);
  });
});

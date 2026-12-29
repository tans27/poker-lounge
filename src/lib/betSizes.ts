import type { LegalActions, PublicTableState } from "../../shared/types.ts";

export interface BetPreset {
  id: "min" | "small" | "medium" | "pot" | "all_in";
  label: string;
  value: number;
  /** False when the size is below the minimum or not less than all-in. */
  available: boolean;
}

/** Usual sizes: multiples of the blind or the raise before the flop, parts of the pot after it. */
export function getBetPresets(
  table: Pick<PublicTableState, "street" | "currentBet" | "config">,
  legal: LegalActions
): BetPreset[] {
  const { minBetOrRaiseTo: min, maxBetOrRaiseTo: max } = legal;
  const bb = table.config.bigBlind;
  const potAfterCall = legal.potSize + legal.callAmount;
  const ofPot = (part: number) => table.currentBet + potAfterCall * part;
  const size = (id: BetPreset["id"], label: string, target: number): BetPreset => {
    const value = Math.round(target);
    return { id, label, value, available: value >= min && value < max };
  };

  let middle: BetPreset[];
  if (table.street !== "preflop") {
    middle = [size("small", "½ Pot", ofPot(0.5)), size("medium", "¾ Pot", ofPot(0.75))];
  } else if (table.currentBet <= bb) {
    middle = [size("small", "2.5 BB", bb * 2.5), size("medium", "3 BB", bb * 3)];
  } else {
    middle = [
      size("small", "2.5x", table.currentBet * 2.5),
      size("medium", "3x", table.currentBet * 3),
    ];
  }

  return [
    { id: "min", label: "Min", value: min, available: true },
    ...middle,
    size("pot", "Pot", ofPot(1)),
    { id: "all_in", label: "All-In", value: max, available: true },
  ];
}

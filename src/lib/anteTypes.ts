import type { AnteType } from "../../shared/types.ts";

export const ANTE_TYPES = [
  { value: "none", label: "Nobody" },
  { value: "classic", label: "Everyone" },
  { value: "bb_ante", label: "Big Blind" },
] as const satisfies ReadonlyArray<{ value: AnteType; label: string }>;

/**
 * The ante amount that fits a newly picked type: "Nobody" means 0, and somebody
 * posting needs an amount, so it starts at one big blind (or a tenth of it each).
 */
export function anteForType(type: AnteType, ante: string, bigBlind: string): string {
  if (type === "none") return "0";
  if (Number(ante) > 0) return ante;
  const bb = Math.max(1, Number(bigBlind) || 1);
  return String(type === "bb_ante" ? bb : Math.max(1, Math.round(bb / 10)));
}

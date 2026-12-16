import type { AnteType } from "../../shared/types.ts";
import type { HandStrengthTier } from "../../shared/evaluator.ts";

export function formatChips(amount: number, bigBlind: number, showBB: boolean): string {
  if (!showBB || bigBlind <= 0) {
    return amount.toLocaleString();
  }
  const bbs = amount / bigBlind;
  const formatted = Number.isInteger(bbs) ? String(bbs) : bbs.toFixed(1);
  return `${formatted} BB`;
}

export function formatNetChips(amount: number, bigBlind: number, showBB: boolean): string {
  const prefix = amount > 0 ? "+" : "";
  return `${prefix}${formatChips(amount, bigBlind, showBB)}`;
}

export function formatStakesLabel(
  sb: number,
  bb: number,
  ante: number,
  anteType: AnteType
): string {
  const base = `${sb}/${bb}`;
  if (ante <= 0 || anteType === "none") return base;
  return `${base} (Ante ${ante}${anteType === "bb_ante" ? " BB" : ""})`;
}

export const HAND_TIER_BADGE_CLASSES: Record<HandStrengthTier, string> = {
  low: "bg-slate-800/90 border-slate-600/70 text-slate-200",
  medium: "bg-sky-500/20 border-sky-400/50 text-sky-200",
  strong: "bg-emerald-500/20 border-emerald-400/60 text-emerald-200",
  monster: "bg-amber-500/25 border-amber-400/70 text-amber-200",
};

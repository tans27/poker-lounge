import type { GameSpeed, TableConfig } from "./types.ts";

/**
 * Every gameplay delay lives here (ms, at "normal" speed).
 * The server owns the pauses; clients only use these values to time animations,
 * so everyone at the table sees the same hand at the same pace.
 */
export const BASE_PACING = {
  /** After a player acts, before the next player's clock starts. */
  actionPauseMs: 1000,
  /** After a betting round closes, before the next street / showdown. */
  streetPauseMs: 1500,
  /** Delay between two hole cards when dealing. */
  dealCardMs: 120,
  /** Extra beat once the last hole card has been dealt. */
  dealSettleMs: 400,
  /** Client: how long an action bubble stays above a seat. */
  actionBubbleMs: 1500,
  /** Client: stagger between the 3 flop cards. */
  flopCardStaggerMs: 260,
  /** Client: chips flying from the pot to the winner. */
  potDistributionMs: 1500,
} as const;

export type PacingKey = keyof typeof BASE_PACING;

export const GAME_SPEEDS: readonly GameSpeed[] = ["relaxed", "normal", "fast"];

export const GAME_SPEED_LABELS: Record<GameSpeed, string> = {
  relaxed: "Relaxed",
  normal: "Normal",
  fast: "Fast",
};

const SPEED_FACTORS: Record<GameSpeed, number> = { relaxed: 1.5, normal: 1, fast: 0.5 };

/** Unknown or missing values (tables created before this setting) mean "normal". */
export function normalizeGameSpeed(value: unknown): GameSpeed {
  return GAME_SPEEDS.includes(value as GameSpeed) ? (value as GameSpeed) : "normal";
}

export function speedFactor(speed: GameSpeed | undefined): number {
  return SPEED_FACTORS[normalizeGameSpeed(speed)];
}

export function pacing(key: PacingKey, speed: GameSpeed | undefined): number {
  return Math.round(BASE_PACING[key] * speedFactor(speed));
}

export function dealDurationMs(playersDealt: number, speed: GameSpeed | undefined): number {
  return playersDealt * 2 * pacing("dealCardMs", speed) + pacing("dealSettleMs", speed);
}

export const DEFAULT_NEXT_HAND_DELAY_SECONDS = 8;
const MAX_FOLD_WIN_DELAY_SECONDS = 5;

/** Seconds between the result and the next hand. Fold wins need less time to read. */
export function nextHandDelaySeconds(
  config: Pick<TableConfig, "nextHandDelaySeconds">,
  uncontested: boolean
): number {
  const delay = Math.max(
    3,
    Math.min(15, config.nextHandDelaySeconds ?? DEFAULT_NEXT_HAND_DELAY_SECONDS)
  );
  return uncontested ? Math.min(delay, MAX_FOLD_WIN_DELAY_SECONDS) : delay;
}

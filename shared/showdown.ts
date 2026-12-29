/**
 * Shared timing for the dramatic showdown reveal.
 * The server extends the next-hand deadline by `computeShowdownRevealMs`,
 * while clients animate hole cards one by one, then the remaining board
 * streets, then the winners / burn cards.
 */
export const SHOWDOWN_INTRO_MS = 300;
export const SHOWDOWN_CARD_STEP_MS = 450;
export const SHOWDOWN_STREET_STEP_MS = 2000;
export const SHOWDOWN_WINNER_PAUSE_MS = 600;
/** All cards are face up, the board is not complete: time to read the win percentages. */
export const SHOWDOWN_ODDS_PAUSE_MS = 2000;

/** Board sizes reached by flop / turn / river. */
const STREET_BOARD_SIZES = [3, 4, 5] as const;

export function countRunoutStages(boardLengthBeforeRunout: number): number {
  return STREET_BOARD_SIZES.filter((n) => boardLengthBeforeRunout < n).length;
}

export function computeShowdownRevealMs(
  hiddenCardSlots: number,
  runoutStages: number
): number {
  return (
    SHOWDOWN_INTRO_MS +
    hiddenCardSlots * SHOWDOWN_CARD_STEP_MS +
    (runoutStages > 0 ? SHOWDOWN_ODDS_PAUSE_MS : 0) +
    runoutStages * SHOWDOWN_STREET_STEP_MS +
    SHOWDOWN_WINNER_PAUSE_MS
  );
}

export interface ShowdownProgress {
  /** Number of opponent hole-card slots already flipped. */
  revealedSlots: number;
  /** Number of board cards that should be visible. */
  boardCount: number;
  /** True once winners / burn cards may be shown. */
  done: boolean;
}

export function getShowdownProgress(
  elapsedMs: number,
  hiddenCardSlots: number,
  baseBoardLength: number,
  finalBoardLength: number
): ShowdownProgress {
  const slotsDone = Math.max(
    0,
    Math.min(
      hiddenCardSlots,
      Math.floor((elapsedMs - SHOWDOWN_INTRO_MS) / SHOWDOWN_CARD_STEP_MS) + 1
    )
  );
  const missingSizes = STREET_BOARD_SIZES.filter(
    (n) => baseBoardLength < n && n <= finalBoardLength
  );
  const holePhaseEnd =
    SHOWDOWN_INTRO_MS +
    hiddenCardSlots * SHOWDOWN_CARD_STEP_MS +
    (missingSizes.length > 0 ? SHOWDOWN_ODDS_PAUSE_MS : 0);

  let boardCount = baseBoardLength;
  let stagesDone = 0;
  if (elapsedMs >= holePhaseEnd) {
    stagesDone = Math.floor((elapsedMs - holePhaseEnd) / SHOWDOWN_STREET_STEP_MS) + 1;
    stagesDone = Math.min(stagesDone, missingSizes.length);
    if (stagesDone > 0) {
      boardCount = missingSizes[stagesDone - 1];
    }
  }

  const boardEnd = holePhaseEnd + missingSizes.length * SHOWDOWN_STREET_STEP_MS;
  const done = elapsedMs >= boardEnd + SHOWDOWN_WINNER_PAUSE_MS;

  return {
    revealedSlots: slotsDone,
    boardCount: done ? finalBoardLength : boardCount,
    done,
  };
}

import type {
  ActionType,
  Card,
  EditableTableSettings,
  HandHistoryAction,
  HandHistoryPlayer,
  HandHistoryRecord,
  HandLogEntry,
  HandStreet,
  HandWinnerInfo,
  LegalActions,
  PendingRequest,
  PotSlice,
  PublicSeatState,
  PublicTableState,
  SeatState,
  SessionLedgerEntry,
  ShowOption,
  TableConfig,
} from "./types.ts";
import { formatCard, shuffleDeck } from "./cards.ts";
import { evaluateHand, type EvaluatedHand } from "./evaluator.ts";
import { calculateSidePots, distributePots } from "./pots.ts";
import { dealDurationMs, nextHandDelaySeconds, pacing, speedFactor } from "./pacing.ts";
import { computeShowdownRevealMs, countRunoutStages } from "./showdown.ts";

/**
 * What happens once the current pause ends. While a step is pending nobody is
 * acting and no turn clock runs.
 */
export type PendingStep =
  | { type: "turn"; seatIndex: number }
  | { type: "street" }
  | { type: "runout" }
  | { type: "fold_win" };

export interface TableEngineState {
  tableId: string;
  config: TableConfig;
  pendingConfig: EditableTableSettings | null;
  hostId: string;
  gameStarted: boolean;
  paused: boolean;
  pausedRemainingMs: number | null;
  /** Pause as soon as the current hand is over. */
  pauseAfterHand?: boolean;
  /** End the table as soon as the current hand is over. */
  endAfterHand?: boolean;
  /** Set once the host has ended the table. Never goes back. */
  endedByHost?: boolean;
  handNumber: number;
  street: HandStreet;
  dealerSeat: number | null;
  sbSeat: number | null;
  bbSeat: number | null;
  actingSeat: number | null;
  turnDeadline: number | null;
  usingTimeBank: boolean;
  pendingStep?: PendingStep | null;
  stepDeadline?: number | null;
  showWindowDeadline: number | null;
  deck: Card[];
  board: Card[];
  rabbitHuntCards: Card[];
  burnCards: Card[];
  showdownRevealMs: number;
  uncontestedWinnerSeat: number | null;
  currentBet: number;
  lastFullRaiseSize: number;
  minReopenSeatTracker: number; // tracks last full-raise bet level
  actedSeatsInRound: number[]; // seats that have had a chance to act since last full raise
  deadAntePot: number;
  /** Chips bet this hand by players who have since left the table (they stay in the pot). */
  departedBets?: number[];
  pots: PotSlice[];
  seats: (SeatState | null)[];
  pendingRequests: PendingRequest[];
  ledger: Record<string, SessionLedgerEntry>;
  recentLog: HandLogEntry[];
  winners: HandWinnerInfo[];
  handActions: HandHistoryAction[];
  /** Everyone dealt into the current hand, with their stack before blinds. */
  handPlayers?: HandHistoryPlayer[];
  /** Per-hand VPIP/PFR tracking by userId */
  handVpipUsers: string[];
  handPfrUsers: string[];
  handDealtUsers: string[];
  spectatorCount: number;
}

export interface EngineCallbacks {
  now?: () => number;
  shuffle?: () => Card[];
  onHandComplete?: (hand: HandHistoryRecord) => void;
}

export function createInitialTableState(
  tableId: string,
  config: TableConfig,
  hostId: string
): TableEngineState {
  const seats = Array.from({ length: config.maxSeats }, () => null);
  return {
    tableId,
    config,
    pendingConfig: null,
    hostId,
    gameStarted: false,
    paused: false,
    pausedRemainingMs: null,
    handNumber: 0,
    street: "idle",
    dealerSeat: null,
    sbSeat: null,
    bbSeat: null,
    actingSeat: null,
    turnDeadline: null,
    usingTimeBank: false,
    pendingStep: null,
    stepDeadline: null,
    showWindowDeadline: null,
    deck: [],
    board: [],
    rabbitHuntCards: [],
    burnCards: [],
    showdownRevealMs: 0,
    uncontestedWinnerSeat: null,
    currentBet: 0,
    lastFullRaiseSize: config.bigBlind,
    minReopenSeatTracker: 0,
    actedSeatsInRound: [],
    deadAntePot: 0,
    departedBets: [],
    pots: [],
    seats,
    pendingRequests: [],
    ledger: {},
    recentLog: [],
    winners: [],
    handActions: [],
    handPlayers: [],
    handVpipUsers: [],
    handPfrUsers: [],
    handDealtUsers: [],
    spectatorCount: 0,
  };
}

function appendLog(
  state: TableEngineState,
  text: string,
  type: HandLogEntry["type"],
  timestamp: number
): void {
  state.recentLog.push({
    id: `${state.handNumber}-${timestamp}-${state.recentLog.length}`,
    handNumber: state.handNumber,
    timestamp,
    text,
    type,
  });
  if (state.recentLog.length > 150) {
    state.recentLog.splice(0, state.recentLog.length - 150);
  }
}

export function ensureLedgerEntry(
  state: TableEngineState,
  userId: string,
  displayName: string
): SessionLedgerEntry {
  let entry = state.ledger[userId];
  if (!entry) {
    entry = {
      userId,
      displayName,
      totalBuyIn: 0,
      totalBuyOut: 0,
      currentStack: 0,
      netChips: 0,
      handsPlayed: 0,
      vpipHands: 0,
      pfrHands: 0,
    };
    state.ledger[userId] = entry;
  } else {
    entry.displayName = displayName;
  }
  return entry;
}

export function syncLedgerStacks(state: TableEngineState): void {
  for (const entry of Object.values(state.ledger)) {
    entry.currentStack = 0;
  }
  for (const seat of state.seats) {
    if (seat) {
      const entry = ensureLedgerEntry(state, seat.userId, seat.displayName);
      entry.currentStack += seat.stack;
    }
  }
  for (const entry of Object.values(state.ledger)) {
    entry.netChips = entry.totalBuyOut + entry.currentStack - entry.totalBuyIn;
  }
}

export function seatPlayer(
  state: TableEngineState,
  seatIndex: number,
  userId: string,
  displayName: string,
  avatarUrl: string | null,
  amount: number,
  timestamp: number,
  companion: string | null = null
): void {
  if (seatIndex < 0 || seatIndex >= state.config.maxSeats) {
    throw new Error("Invalid seat index");
  }
  if (state.seats[seatIndex] !== null) {
    throw new Error("Seat is already occupied");
  }
  if (state.seats.some((s) => s?.userId === userId)) {
    throw new Error("Player is already seated");
  }
  const handInProgress = state.street !== "idle" && state.street !== "showdown";
  state.seats[seatIndex] = {
    seatIndex,
    userId,
    displayName,
    avatarUrl,
    companion,
    stack: amount,
    pendingRebuyChips: 0,
    betThisStreet: 0,
    totalCommittedThisHand: 0,
    holeCards: null,
    revealedCards: null,
    status: handInProgress ? "waiting_next_hand" : "active",
    sittingOut: false,
    timeBankRemaining: state.config.timeBankSeconds,
    hasActedThisStreet: false,
    isConnected: true,
    showOption: "muck",
  };

  const entry = ensureLedgerEntry(state, userId, displayName);
  entry.totalBuyIn += amount;
  syncLedgerStacks(state);
  appendLog(state, `${displayName} sat at Seat ${seatIndex + 1} with ${amount} chips`, "system", timestamp);
}

export function addChipsToSeat(
  state: TableEngineState,
  userId: string,
  amount: number,
  timestamp: number
): void {
  const seat = state.seats.find((s) => s?.userId === userId);
  if (!seat) throw new Error("Player is not seated");
  seat.stack += amount;
  const entry = ensureLedgerEntry(state, userId, seat.displayName);
  entry.totalBuyIn += amount;
  syncLedgerStacks(state);
  appendLog(state, `${seat.displayName} added ${amount} chips`, "system", timestamp);
}

/**
 * Checks whether a seated player is eligible to rebuy:
 * - Must be seated
 * - Cannot rebuy while actively involved in an in-progress hand
 * - Must be busted (stack === 0)
 */
export function getRebuyEligibility(
  state: TableEngineState,
  userId: string
): { allowed: true; seat: SeatState } | { allowed: false; reason: string; stale: boolean } {
  const seat = state.seats.find((s) => s?.userId === userId);
  if (!seat) {
    return { allowed: false, reason: "Player is not seated", stale: true };
  }

  const handInProgress = state.street !== "idle" && state.street !== "showdown";
  const inCurrentHand =
    seat.status === "active" || seat.status === "all_in" || seat.status === "folded";

  if (handInProgress && inCurrentHand) {
    return {
      allowed: false,
      reason: "Cannot rebuy while a hand is in progress",
      stale: false,
    };
  }

  if (seat.stack > 0) {
    return {
      allowed: false,
      reason: "Rebuy is only available when you are out of chips (0 stack)",
      stale: true,
    };
  }

  return { allowed: true, seat };
}

/**
 * Credits rebuy chips to a busted seat after verifying eligibility.
 * If another hand is currently in progress, marks the seat waiting_next_hand.
 */
export function applyBustedRebuy(
  state: TableEngineState,
  userId: string,
  amount: number,
  timestamp: number
): void {
  const check = getRebuyEligibility(state, userId);
  if (!check.allowed) {
    throw new Error(check.reason);
  }
  addChipsToSeat(state, userId, amount, timestamp);
  check.seat.sittingOut = false;
  const handInProgress = state.street !== "idle" && state.street !== "showdown";
  if (handInProgress) {
    check.seat.status = "waiting_next_hand";
  } else {
    check.seat.status = "active";
  }
  resumeGameIfReady(state);
}

export function applyQueuedRebuys(state: TableEngineState, timestamp: number): void {
  for (const seat of state.seats) {
    if (!seat) continue;
    const queued = seat.pendingRebuyChips ?? 0;
    if (queued <= 0) continue;
    seat.pendingRebuyChips = 0;
    const maxAllowed = Math.max(0, state.config.maxBuyIn - seat.stack);
    const addAmount = Math.min(queued, maxAllowed);
    if (addAmount > 0) {
      addChipsToSeat(state, seat.userId, addAmount, timestamp);
      if (seat.sittingOut && seat.stack > 0) {
        seat.sittingOut = false;
      }
    }
  }
}

export function standUpSeat(
  state: TableEngineState,
  seatIndex: number,
  timestamp: number,
  reason = "stood up",
  callbacks: EngineCallbacks = {}
): void {
  if (!state.seats[seatIndex]) return;
  const stepCallbacks: EngineCallbacks = { ...callbacks, now: () => timestamp };

  // Resolve any pause first: the pending step may depend on the leaving player
  runPendingStep(state, stepCallbacks);

  const seat = state.seats[seatIndex];
  if (!seat) return;

  const inHand = () => state.street !== "idle" && state.street !== "showdown";
  if (inHand() && seat.status === "all_in") {
    throw new Error("An all-in player can only leave once the hand is over");
  }

  // If currently in an active hand and still active, fold them first
  if (inHand() && seat.status === "active") {
    if (state.actingSeat === seatIndex) {
      applyAction(state, seatIndex, "fold", undefined, stepCallbacks);
      runPendingStep(state, stepCallbacks);
    } else {
      seat.status = "folded";
      seat.foldedCards = seat.holeCards;
      seat.holeCards = null;
      appendLog(state, `${seat.displayName} folded (${reason})`, "action", timestamp);
      const contenders = state.seats.filter(
        (s) => s && (s.status === "active" || s.status === "all_in")
      );
      if (contenders.length === 1) awardFoldWin(state, timestamp, stepCallbacks);
    }
  }

  const latestSeat = state.seats[seatIndex];
  if (!latestSeat) return;

  const entry = ensureLedgerEntry(state, latestSeat.userId, latestSeat.displayName);
  entry.totalBuyOut += latestSeat.stack;
  state.seats[seatIndex] = null;
  if (inHand()) {
    if (latestSeat.totalCommittedThisHand > 0) {
      (state.departedBets ??= []).push(latestSeat.totalCommittedThisHand);
    }
    rebuildPots(state);
  }
  state.pendingRequests = state.pendingRequests.filter(
    (r) => !(r.userId === latestSeat.userId && r.type === "rebuy")
  );
  syncLedgerStacks(state);
  syncAutoStartEligibility(state);
  if (state.paused) freezeClock(state, timestamp);
  appendLog(
    state,
    `${latestSeat.displayName} ${reason} with ${latestSeat.stack} chips`,
    "system",
    timestamp
  );
}

export function syncAutoStartEligibility(state: TableEngineState): void {
  if (state.street !== "idle" && state.street !== "showdown") return;
  const readyCount = getOccupiedEligibleIndices(state).length;
  if (readyCount <= 1) {
    state.gameStarted = false;
    state.showWindowDeadline = null;
    state.pausedRemainingMs = null;
  }
}

/**
 * The game stops by itself when fewer than two players can play. When a player
 * comes back (rebuy, sitting back in), a game that was already running goes on
 * without the host having to start it again.
 */
export function resumeGameIfReady(state: TableEngineState): void {
  if (state.handNumber > 0 && getOccupiedEligibleIndices(state).length >= 2) {
    state.gameStarted = true;
  }
}

function getOccupiedEligibleIndices(state: TableEngineState): number[] {
  const indices: number[] = [];
  for (let i = 0; i < state.seats.length; i++) {
    const s = state.seats[i];
    if (s && !s.sittingOut && s.stack > 0) {
      indices.push(i);
    }
  }
  return indices;
}

function nextOccupiedIndexFrom(
  eligibleIndices: number[],
  afterIndex: number,
  maxSeats: number
): number {
  for (let offset = 1; offset <= maxSeats; offset++) {
    const idx = (afterIndex + offset) % maxSeats;
    if (eligibleIndices.includes(idx)) return idx;
  }
  return eligibleIndices[0];
}

function nextActingSeat(state: TableEngineState, fromSeat: number): number | null {
  const max = state.config.maxSeats;
  for (let offset = 1; offset <= max; offset++) {
    const idx = (fromSeat + offset) % max;
    const seat = state.seats[idx];
    if (seat && seat.status === "active" && seat.stack > 0) {
      return idx;
    }
  }
  return null;
}

function rebuildPots(state: TableEngineState): void {
  const contributions = new Map<number, number>();
  const eligible = new Set<number>();
  let anyAllIn = false;
  let liveTotal = 0;

  for (const seat of state.seats) {
    if (!seat) continue;
    if (seat.totalCommittedThisHand > 0) {
      contributions.set(seat.seatIndex, seat.totalCommittedThisHand);
      liveTotal += seat.totalCommittedThisHand;
    }
    if (seat.status === "active" || seat.status === "all_in") {
      eligible.add(seat.seatIndex);
      if (seat.status === "all_in") {
        anyAllIn = true;
      }
    }
  }

  // Negative keys: these bets belong to no seat, so they can never be won back
  (state.departedBets ?? []).forEach((amount, i) => {
    contributions.set(-1 - i, amount);
    liveTotal += amount;
  });

  const dead = state.deadAntePot ?? 0;

  if (!anyAllIn) {
    const total = liveTotal + dead;
    state.pots =
      total > 0
        ? [{ amount: total, eligibleSeats: Array.from(eligible).sort((a, b) => a - b) }]
        : [];
    return;
  }

  const slices = calculateSidePots(contributions, eligible);
  if (dead > 0) {
    if (slices.length > 0) {
      slices[0].amount += dead;
      // Include any contender who went all-in posting only the ante
      for (const seatIdx of eligible) {
        if (!contributions.has(seatIdx) && !slices[0].eligibleSeats.includes(seatIdx)) {
          slices[0].eligibleSeats.push(seatIdx);
        }
      }
      slices[0].eligibleSeats.sort((a, b) => a - b);
    } else {
      slices.push({ amount: dead, eligibleSeats: Array.from(eligible).sort((a, b) => a - b) });
    }
  }
  state.pots = slices;
}

export function applyPendingConfigIfIdle(state: TableEngineState, timestamp: number): void {
  if (!state.pendingConfig) return;
  state.config.smallBlind = state.pendingConfig.smallBlind;
  state.config.bigBlind = state.pendingConfig.bigBlind;
  state.config.ante = state.pendingConfig.ante;
  state.config.anteType = state.pendingConfig.anteType;
  state.config.turnTimerSeconds = state.pendingConfig.turnTimerSeconds;
  state.config.timeBankSeconds = state.pendingConfig.timeBankSeconds;
  if (state.pendingConfig.nextHandDelaySeconds !== undefined) {
    state.config.nextHandDelaySeconds = state.pendingConfig.nextHandDelaySeconds;
  }
  if (state.pendingConfig.gameSpeed !== undefined) {
    state.config.gameSpeed = state.pendingConfig.gameSpeed;
  }
  state.config.rabbitHuntEnabled = state.pendingConfig.rabbitHuntEnabled;
  state.pendingConfig = null;
  appendLog(
    state,
    `Blinds updated to ${state.config.smallBlind}/${state.config.bigBlind}` +
      (state.config.ante > 0 && state.config.anteType !== "none"
        ? ` (Ante ${state.config.ante} ${state.config.anteType === "bb_ante" ? "BB" : "Classic"})`
        : ""),
    "system",
    timestamp
  );
}

export function canStartHand(state: TableEngineState): boolean {
  if (!state.gameStarted || state.paused) return false;
  return getOccupiedEligibleIndices(state).length >= 2;
}

export function startHand(state: TableEngineState, callbacks: EngineCallbacks = {}): boolean {
  const now = callbacks.now ? callbacks.now() : Date.now();
  if (state.paused) return false;
  state.gameStarted = true;
  state.pendingStep = null;
  state.stepDeadline = null;

  applyQueuedRebuys(state, now);

  // Reset seats with 0 stack to sitting out
  for (const seat of state.seats) {
    if (seat && seat.stack <= 0) {
      seat.sittingOut = true;
      seat.status = "sitting_out";
    }
  }

  applyPendingConfigIfIdle(state, now);

  const eligible = getOccupiedEligibleIndices(state);
  if (eligible.length < 2) {
    state.street = "idle";
    state.actingSeat = null;
    state.turnDeadline = null;
    state.usingTimeBank = false;
    state.showWindowDeadline = null;
    state.gameStarted = false;
    return false;
  }

  state.handNumber += 1;
  state.street = "preflop";
  state.board = [];
  state.rabbitHuntCards = [];
  state.burnCards = [];
  state.showdownRevealMs = 0;
  state.uncontestedWinnerSeat = null;
  state.winners = [];
  state.deadAntePot = 0;
  state.departedBets = [];
  state.pots = [];
  state.handActions = [];
  state.handPlayers = [];
  state.handVpipUsers = [];
  state.handPfrUsers = [];
  state.handDealtUsers = [];
  state.showWindowDeadline = null;
  state.usingTimeBank = false;

  const deck = callbacks.shuffle ? callbacks.shuffle() : shuffleDeck();
  state.deck = deck;

  const maxSeats = state.config.maxSeats;
  const dealerSeat =
    state.dealerSeat === null
      ? eligible[0]
      : nextOccupiedIndexFrom(eligible, state.dealerSeat, maxSeats);
  state.dealerSeat = dealerSeat;

  // Heads-up rule: Dealer is SB, other player is BB
  const isHeadsUp = eligible.length === 2;
  const sbSeat = isHeadsUp ? dealerSeat : nextOccupiedIndexFrom(eligible, dealerSeat, maxSeats);
  const bbSeat = nextOccupiedIndexFrom(eligible, sbSeat, maxSeats);
  state.sbSeat = sbSeat;
  state.bbSeat = bbSeat;

  // Initialize seats for the hand
  let deckCursor = 0;
  for (const seat of state.seats) {
    if (!seat) continue;
    seat.betThisStreet = 0;
    seat.totalCommittedThisHand = 0;
    seat.hasActedThisStreet = false;
    seat.revealedCards = null;
    seat.foldedCards = null;
    seat.showOption = "muck";
    seat.lastActionLabel = undefined;

    if (!seat.sittingOut && seat.stack > 0) {
      seat.status = "active";
      seat.holeCards = [deck[deckCursor++], deck[deckCursor++]];
      state.handDealtUsers.push(seat.userId);
      state.handPlayers.push({
        seatIndex: seat.seatIndex,
        userId: seat.userId,
        displayName: seat.displayName,
        avatarUrl: seat.avatarUrl,
        startStack: seat.stack,
      });
      const ledgerEntry = ensureLedgerEntry(state, seat.userId, seat.displayName);
      ledgerEntry.handsPlayed += 1;
    } else {
      seat.status = "sitting_out";
      seat.holeCards = null;
    }
  }
  state.deck = deck.slice(deckCursor);

  appendLog(
    state,
    `Hand #${state.handNumber} started (${state.config.smallBlind}/${state.config.bigBlind})`,
    "deal",
    now
  );

  // Post Antes (dead money: does NOT count toward betThisStreet for preflop call calculations)
  if (state.config.ante > 0 && state.config.anteType !== "none") {
    if (state.config.anteType === "classic") {
      for (const seatIdx of eligible) {
        const seat = state.seats[seatIdx]!;
        const anteAmt = Math.min(state.config.ante, seat.stack);
        if (anteAmt > 0) {
          seat.stack -= anteAmt;
          state.deadAntePot += anteAmt;
          if (seat.stack === 0) seat.status = "all_in";
          state.handActions.push({
            street: "preflop",
            seatIndex: seatIdx,
            userId: seat.userId,
            displayName: seat.displayName,
            action: "post_ante",
            amount: anteAmt,
            added: anteAmt,
          });
          appendLog(state, `${seat.displayName} posted ante ${anteAmt}`, "action", now);
        }
      }
    } else if (state.config.anteType === "bb_ante") {
      const bbPlayer = state.seats[bbSeat]!;
      const anteAmt = Math.min(state.config.ante, bbPlayer.stack);
      if (anteAmt > 0) {
        bbPlayer.stack -= anteAmt;
        state.deadAntePot += anteAmt;
        if (bbPlayer.stack === 0) bbPlayer.status = "all_in";
        state.handActions.push({
          street: "preflop",
          seatIndex: bbSeat,
          userId: bbPlayer.userId,
          displayName: bbPlayer.displayName,
          action: "post_ante",
          amount: anteAmt,
          added: anteAmt,
        });
        appendLog(state, `${bbPlayer.displayName} posted BB ante ${anteAmt}`, "action", now);
      }
    }
  }

  // Post Small Blind
  const sbPlayer = state.seats[sbSeat]!;
  const sbAmt = Math.min(state.config.smallBlind, sbPlayer.stack);
  sbPlayer.stack -= sbAmt;
  sbPlayer.betThisStreet += sbAmt;
  sbPlayer.totalCommittedThisHand += sbAmt;
  if (sbPlayer.stack === 0) sbPlayer.status = "all_in";
  state.handActions.push({
    street: "preflop",
    seatIndex: sbSeat,
    userId: sbPlayer.userId,
    displayName: sbPlayer.displayName,
    action: "post_sb",
    amount: sbAmt,
    added: sbAmt,
  });
  appendLog(state, `${sbPlayer.displayName} posted SB ${sbAmt}`, "action", now);

  // Post Big Blind
  const bbPlayer = state.seats[bbSeat]!;
  const bbAmt = Math.min(state.config.bigBlind, bbPlayer.stack);
  bbPlayer.stack -= bbAmt;
  bbPlayer.betThisStreet += bbAmt;
  bbPlayer.totalCommittedThisHand += bbAmt;
  if (bbPlayer.stack === 0) bbPlayer.status = "all_in";
  state.handActions.push({
    street: "preflop",
    seatIndex: bbSeat,
    userId: bbPlayer.userId,
    displayName: bbPlayer.displayName,
    action: "post_bb",
    amount: bbAmt,
    added: bbAmt,
  });
  appendLog(state, `${bbPlayer.displayName} posted BB ${bbAmt}`, "action", now);

  // The price to play is the full big blind, also when the big blind is all-in for less
  state.currentBet = state.config.bigBlind;
  state.lastFullRaiseSize = state.config.bigBlind;
  state.minReopenSeatTracker = state.currentBet;
  state.actedSeatsInRound = [];

  rebuildPots(state);

  const dealMs = dealDurationMs(eligible.length, state.config.gameSpeed);

  // Check if everyone (or all but one) is already all-in from blinds/antes
  const activeWithChips = state.seats.filter((s) => s && s.status === "active" && s.stack > 0);
  if (activeWithChips.length <= 1) {
    // Check if the 1 active player still faces a higher bet
    const loneActive = activeWithChips[0];
    if (!loneActive || coversEveryone(state, loneActive)) {
      state.actingSeat = null;
      state.turnDeadline = null;
      scheduleStep(state, { type: "runout" }, dealMs, now);
      syncLedgerStacks(state);
      return true;
    }
  }

  // First to act preflop: left of BB (in heads-up, that's SB = dealer)
  const firstToAct = nextActingSeat(state, bbSeat);
  state.actingSeat = null;
  state.turnDeadline = null;
  if (firstToAct !== null) {
    scheduleStep(state, { type: "turn", seatIndex: firstToAct }, dealMs, now);
  }
  syncLedgerStacks(state);
  return true;
}

export function getLegalActions(state: TableEngineState, seatIndex: number): LegalActions | null {
  if (state.actingSeat !== seatIndex) return null;
  if (state.street === "idle" || state.street === "showdown") return null;
  const seat = state.seats[seatIndex];
  if (!seat || seat.status !== "active") return null;

  const toCall = Math.max(0, state.currentBet - seat.betThisStreet);
  const canCheck = toCall === 0;
  const canCall = toCall > 0 && seat.stack > 0;
  const callAmount = Math.min(toCall, seat.stack);
  const maxBetOrRaiseTo = seat.betThisStreet + seat.stack;

  const totalPot = state.pots.reduce((sum, p) => sum + p.amount, 0);

  // Determine whether raising is reopened for this player
  const alreadyActedAfterLastFullRaise = state.actedSeatsInRound.includes(seatIndex);
  const canBet = state.currentBet === 0 && seat.stack > 0;
  const canRaise =
    state.currentBet > 0 &&
    seat.stack > toCall &&
    !alreadyActedAfterLastFullRaise;

  let minBetOrRaiseTo = maxBetOrRaiseTo;
  if (canBet) {
    minBetOrRaiseTo = Math.min(state.config.bigBlind, maxBetOrRaiseTo);
  } else if (canRaise) {
    minBetOrRaiseTo = Math.min(
      state.currentBet + state.lastFullRaiseSize,
      maxBetOrRaiseTo
    );
  }

  return {
    canFold: !canCheck,
    canCheck,
    canCall,
    callAmount,
    canBet,
    canRaise,
    minBetOrRaiseTo,
    maxBetOrRaiseTo,
    potSize: totalPot,
  };
}

export function applyAction(
  state: TableEngineState,
  seatIndex: number,
  action: ActionType,
  targetAmount: number | undefined,
  callbacks: EngineCallbacks = {}
): void {
  const now = callbacks.now ? callbacks.now() : Date.now();
  const legal = getLegalActions(state, seatIndex);
  if (!legal) {
    throw new Error("It is not this seat's turn to act");
  }
  const seat = state.seats[seatIndex]!;

  if (state.usingTimeBank && state.turnDeadline !== null) {
    seat.timeBankRemaining = Math.max(0, Math.ceil((state.turnDeadline - now) / 1000));
  }

  if (action === "fold") {
    seat.status = "folded";
    seat.foldedCards = seat.holeCards;
    seat.holeCards = null;
    seat.lastActionLabel = "Fold";
    state.handActions.push({
      street: state.street,
      seatIndex,
      userId: seat.userId,
      displayName: seat.displayName,
      action: "fold",
      amount: 0,
      added: 0,
    });
    appendLog(state, `${seat.displayName} folded`, "action", now);
  } else if (action === "check") {
    if (!legal.canCheck) throw new Error("Cannot check when facing a bet");
    seat.hasActedThisStreet = true;
    seat.lastActionLabel = "Check";
    if (!state.actedSeatsInRound.includes(seatIndex)) {
      state.actedSeatsInRound.push(seatIndex);
    }
    state.handActions.push({
      street: state.street,
      seatIndex,
      userId: seat.userId,
      displayName: seat.displayName,
      action: "check",
      amount: 0,
      added: 0,
    });
    appendLog(state, `${seat.displayName} checked`, "action", now);
  } else if (action === "call") {
    if (!legal.canCall) throw new Error("Nothing to call");
    const paid = legal.callAmount;
    seat.stack -= paid;
    seat.betThisStreet += paid;
    seat.totalCommittedThisHand += paid;
    seat.hasActedThisStreet = true;
    if (seat.stack === 0) {
      seat.status = "all_in";
      seat.lastActionLabel = "All-In";
    } else {
      seat.lastActionLabel = `Call ${paid}`;
    }
    if (!state.actedSeatsInRound.includes(seatIndex)) {
      state.actedSeatsInRound.push(seatIndex);
    }
    if (state.street === "preflop" && !state.handVpipUsers.includes(seat.userId)) {
      state.handVpipUsers.push(seat.userId);
    }
    state.handActions.push({
      street: state.street,
      seatIndex,
      userId: seat.userId,
      displayName: seat.displayName,
      action: "call",
      amount: paid,
      added: paid,
    });
    appendLog(
      state,
      `${seat.displayName} called ${paid}${seat.status === "all_in" ? " (All-In)" : ""}`,
      "action",
      now
    );
  } else if (action === "bet" || action === "raise" || action === "all_in") {
    let desiredTotal =
      action === "all_in"
        ? legal.maxBetOrRaiseTo
        : Math.floor(targetAmount ?? legal.minBetOrRaiseTo);

    if (desiredTotal > legal.maxBetOrRaiseTo) {
      desiredTotal = legal.maxBetOrRaiseTo;
    }

    if (action === "all_in" && desiredTotal <= state.currentBet) {
      // All-in that does not exceed currentBet is treated as a call all-in
      const paid = Math.min(seat.stack, Math.max(0, state.currentBet - seat.betThisStreet));
      seat.stack -= paid;
      seat.betThisStreet += paid;
      seat.totalCommittedThisHand += paid;
      seat.status = "all_in";
      seat.hasActedThisStreet = true;
      seat.lastActionLabel = "All-In";
      if (!state.actedSeatsInRound.includes(seatIndex)) {
        state.actedSeatsInRound.push(seatIndex);
      }
      if (state.street === "preflop" && paid > 0 && !state.handVpipUsers.includes(seat.userId)) {
        state.handVpipUsers.push(seat.userId);
      }
      state.handActions.push({
        street: state.street,
        seatIndex,
        userId: seat.userId,
        displayName: seat.displayName,
        action: "all_in",
        amount: paid,
        added: paid,
      });
      appendLog(state, `${seat.displayName} went All-In for ${seat.betThisStreet}`, "action", now);
    } else {
      if (state.currentBet === 0) {
        if (!legal.canBet) throw new Error("Cannot bet");
      } else {
        if (!legal.canRaise && action !== "all_in") {
          throw new Error("Raising is not allowed on an incomplete all-in");
        }
        if (legal.canRaise && desiredTotal < legal.minBetOrRaiseTo && desiredTotal < legal.maxBetOrRaiseTo) {
          throw new Error(`Minimum bet/raise is ${legal.minBetOrRaiseTo}`);
        }
      }

      if (desiredTotal < legal.minBetOrRaiseTo && desiredTotal < legal.maxBetOrRaiseTo) {
        throw new Error(`Minimum bet/raise is ${legal.minBetOrRaiseTo}`);
      }

      const added = desiredTotal - seat.betThisStreet;
      if (added <= 0 || added > seat.stack) {
        throw new Error("Invalid bet amount");
      }

      const prevBet = state.currentBet;
      const raiseDelta = desiredTotal - prevBet;
      const isFullRaise =
        prevBet === 0
          ? desiredTotal >= state.config.bigBlind
          : raiseDelta >= state.lastFullRaiseSize;

      seat.stack -= added;
      seat.betThisStreet = desiredTotal;
      seat.totalCommittedThisHand += added;
      seat.hasActedThisStreet = true;
      if (seat.stack === 0) {
        seat.status = "all_in";
      }

      const verb: ActionType =
        seat.status === "all_in" ? "all_in" : prevBet === 0 ? "bet" : "raise";

      seat.lastActionLabel =
        seat.status === "all_in"
          ? `All-In ${desiredTotal}`
          : prevBet === 0
            ? `Bet ${desiredTotal}`
            : `Raise ${desiredTotal}`;

      if (desiredTotal > state.currentBet) {
        state.currentBet = desiredTotal;
      }

      if (isFullRaise) {
        if (prevBet === 0) {
          state.lastFullRaiseSize = Math.max(state.config.bigBlind, desiredTotal);
        } else {
          state.lastFullRaiseSize = raiseDelta;
        }
        // Reset actedSeatsInRound so everyone else can raise again
        state.actedSeatsInRound = [seatIndex];
      } else {
        // Incomplete all-in raise: does NOT reopen raising for players who already acted
        if (!state.actedSeatsInRound.includes(seatIndex)) {
          state.actedSeatsInRound.push(seatIndex);
        }
      }

      if (state.street === "preflop") {
        if (!state.handVpipUsers.includes(seat.userId)) {
          state.handVpipUsers.push(seat.userId);
        }
        if (!state.handPfrUsers.includes(seat.userId)) {
          state.handPfrUsers.push(seat.userId);
        }
      }

      state.handActions.push({
        street: state.street,
        seatIndex,
        userId: seat.userId,
        displayName: seat.displayName,
        action: verb,
        amount: desiredTotal,
        added,
      });

      appendLog(
        state,
        `${seat.displayName} ${prevBet === 0 ? "bet" : "raised to"} ${desiredTotal}${
          seat.status === "all_in" ? " (All-In)" : ""
        }`,
        "action",
        now
      );
    }
  }

  rebuildPots(state);
  advanceAfterAction(state, seatIndex, now);
  syncLedgerStacks(state);
  if (state.paused) freezeClock(state, now);
}

function scheduleStep(
  state: TableEngineState,
  step: PendingStep,
  delayMs: number,
  now: number
): void {
  state.actingSeat = null;
  state.turnDeadline = null;
  state.usingTimeBank = false;
  state.pendingStep = step;
  state.stepDeadline = now + delayMs;
}

function startTurn(state: TableEngineState, seatIndex: number | null, now: number): void {
  state.actingSeat = seatIndex;
  state.usingTimeBank = false;
  state.turnDeadline =
    seatIndex !== null ? now + state.config.turnTimerSeconds * 1000 : null;
}

/** Ends the current pause and performs whatever was waiting. Returns false if nothing was. */
export function runPendingStep(
  state: TableEngineState,
  callbacks: EngineCallbacks = {}
): boolean {
  const step = state.pendingStep;
  if (!step) return false;
  const now = callbacks.now ? callbacks.now() : Date.now();
  state.pendingStep = null;
  state.stepDeadline = null;

  switch (step.type) {
    case "turn":
      startTurn(state, step.seatIndex, now);
      break;
    case "street":
      advanceStreet(state, now, callbacks);
      break;
    case "runout":
      runoutToShowdown(state, now, callbacks);
      break;
    case "fold_win":
      awardFoldWin(state, now, callbacks);
      break;
  }
  syncLedgerStacks(state);
  if (state.paused) freezeClock(state, now);
  return true;
}

/** Stops whichever clock is running and remembers how much time was left. */
export function freezeClock(state: TableEngineState, now: number): void {
  const deadline = state.stepDeadline ?? state.turnDeadline ?? state.showWindowDeadline;
  if (deadline === null) return;
  state.pausedRemainingMs = Math.max(1000, deadline - now);
  state.stepDeadline = null;
  state.turnDeadline = null;
  state.showWindowDeadline = null;
}

/** Restarts the clock stopped by freezeClock. Returns false if there was none. */
export function resumeClock(state: TableEngineState, now: number): boolean {
  if (state.pausedRemainingMs === null) return false;
  const deadline = now + state.pausedRemainingMs;
  if (state.pendingStep) state.stepDeadline = deadline;
  else if (state.actingSeat !== null) state.turnDeadline = deadline;
  else if (state.street === "showdown") state.showWindowDeadline = deadline;
  else return false;
  state.pausedRemainingMs = null;
  return true;
}

function isHandRunning(state: TableEngineState): boolean {
  return state.street !== "idle" && state.street !== "showdown";
}

/** Pauses the table. A running hand is always played to its end first. */
export function requestPause(state: TableEngineState, now: number): void {
  if (state.paused) return;
  if (isHandRunning(state)) {
    state.pauseAfterHand = true;
    return;
  }
  state.pauseAfterHand = false;
  state.paused = true;
  freezeClock(state, now);
}

/** Ends the table for good. A running hand is always played to its end first. */
export function requestEndTable(state: TableEngineState, now: number): void {
  if (!isHandRunning(state)) {
    endTable(state, now);
    return;
  }
  state.endAfterHand = true;
  // A hand frozen by an older version has to run again to reach its end
  if (state.paused) {
    state.paused = false;
    resumeClock(state, now);
  }
}

function endTable(state: TableEngineState, now: number): void {
  state.endedByHost = true;
  state.endAfterHand = false;
  state.pauseAfterHand = false;
  state.gameStarted = false;
  state.paused = false;
  state.pausedRemainingMs = null;
  state.showWindowDeadline = null;
  state.pendingRequests = [];
  state.pendingConfig = null;
  syncLedgerStacks(state);
  appendLog(state, "The host ended the table", "system", now);
}

/** Carries out what the host asked for while the hand was still running. */
function applyHandEndRequests(state: TableEngineState, now: number): void {
  if (state.endAfterHand) endTable(state, now);
  else if (state.pauseAfterHand) requestPause(state, now);
}

function getNextHandDeadline(state: TableEngineState, now: number): number | null {
  const readyCount = state.seats.filter(
    (s) => s !== null && !s.sittingOut && s.stack > 0
  ).length;
  if (readyCount < 2) return null;
  const delaySec = nextHandDelaySeconds(state.config, state.uncontestedWinnerSeat !== null);
  return now + (state.showdownRevealMs ?? 0) + delaySec * 1000;
}

/** Nobody still in the hand has put in more than this player: there is nothing left to call. */
function coversEveryone(state: TableEngineState, player: SeatState): boolean {
  return state.seats.every(
    (s) =>
      !s ||
      (s.status !== "active" && s.status !== "all_in") ||
      s.betThisStreet <= player.betThisStreet
  );
}

function advanceAfterAction(
  state: TableEngineState,
  lastActedSeat: number,
  now: number
): void {
  const speed = state.config.gameSpeed;
  const remainingContenders = state.seats.filter(
    (s) => s && (s.status === "active" || s.status === "all_in")
  );

  // Everyone else folded -> uncontested win!
  if (remainingContenders.length === 1) {
    scheduleStep(state, { type: "fold_win" }, pacing("actionPauseMs", speed), now);
    return;
  }

  // Check if betting round is complete
  const activePlayers = state.seats.filter((s) => s && s.status === "active");
  const allActiveMatchedAndActed = activePlayers.every(
    (s) => s!.hasActedThisStreet && s!.betThisStreet === state.currentBet
  );

  // Also handle case where 1 active player remains and all others are all-in, and that 1 player has matched currentBet
  const canAnyBettingContinue =
    activePlayers.length > 1 ||
    (activePlayers.length === 1 && !coversEveryone(state, activePlayers[0]!));

  if (!allActiveMatchedAndActed && canAnyBettingContinue) {
    // Move to next active player who still needs to act or match
    const nextSeat = findNextPendingSeat(state, lastActedSeat);
    if (nextSeat !== null) {
      scheduleStep(
        state,
        { type: "turn", seatIndex: nextSeat },
        pacing("actionPauseMs", speed),
        now
      );
      return;
    }
  }

  // Betting round finished. If <= 1 active player can still bet, runout remaining streets
  if (activePlayers.length <= 1) {
    scheduleStep(state, { type: "runout" }, pacing("streetPauseMs", speed), now);
    return;
  }

  // Leave the final bets visible for a moment, then deal the next street
  scheduleStep(state, { type: "street" }, pacing("streetPauseMs", speed), now);
}

function awardFoldWin(
  state: TableEngineState,
  now: number,
  callbacks: EngineCallbacks
): void {
  const winner = state.seats.find(
    (s) => s && (s.status === "active" || s.status === "all_in")
  );
  if (!winner) return;
  const potTotal = state.pots.reduce((sum, p) => sum + p.amount, 0);
  winner.stack += potTotal;

  state.street = "showdown";
  state.actingSeat = null;
  state.turnDeadline = null;
  state.usingTimeBank = false;
  state.uncontestedWinnerSeat = winner.seatIndex;
  state.showdownRevealMs = 0;
  applyQueuedRebuys(state, now);
  state.showWindowDeadline = getNextHandDeadline(state, now);
  syncAutoStartEligibility(state);
  state.winners = [
    {
      seatIndex: winner.seatIndex,
      userId: winner.userId,
      displayName: winner.displayName,
      amount: potTotal,
    },
  ];

  appendLog(
    state,
    `${winner.displayName} won ${potTotal} (uncontested)`,
    "pot",
    now
  );

  finalizeHandStatsAndHistory(state, potTotal, now, callbacks);
}

function findNextPendingSeat(state: TableEngineState, fromSeat: number): number | null {
  const max = state.config.maxSeats;
  for (let offset = 1; offset <= max; offset++) {
    const idx = (fromSeat + offset) % max;
    const seat = state.seats[idx];
    if (
      seat &&
      seat.status === "active" &&
      seat.stack > 0 &&
      (!seat.hasActedThisStreet || seat.betThisStreet < state.currentBet)
    ) {
      return idx;
    }
  }
  return null;
}

function resetStreetBetting(state: TableEngineState): void {
  state.currentBet = 0;
  state.lastFullRaiseSize = state.config.bigBlind;
  state.actedSeatsInRound = [];
  for (const seat of state.seats) {
    if (!seat) continue;
    seat.betThisStreet = 0;
    seat.hasActedThisStreet = false;
    if (seat.status === "active") {
      seat.lastActionLabel = undefined;
    }
  }
}

function dealNextBoardCards(state: TableEngineState, count: number): Card[] {
  // Burn 1 card before dealing street (standard casino procedure)
  if (state.deck.length > count) {
    const burned = state.deck.shift();
    if (burned) {
      (state.burnCards ??= []).push(burned);
    }
  }
  const dealt = state.deck.splice(0, count);
  state.board.push(...dealt);
  return dealt;
}

function advanceStreet(
  state: TableEngineState,
  now: number,
  callbacks: EngineCallbacks
): void {
  resetStreetBetting(state);

  if (state.street === "preflop") {
    state.street = "flop";
    const dealt = dealNextBoardCards(state, 3);
    appendLog(state, `Flop: ${dealt.map(formatCard).join(" ")}`, "deal", now);
  } else if (state.street === "flop") {
    state.street = "turn";
    const dealt = dealNextBoardCards(state, 1);
    appendLog(state, `Turn: ${dealt.map(formatCard).join(" ")}`, "deal", now);
  } else if (state.street === "turn") {
    state.street = "river";
    const dealt = dealNextBoardCards(state, 1);
    appendLog(state, `River: ${dealt.map(formatCard).join(" ")}`, "deal", now);
  } else if (state.street === "river") {
    resolveShowdown(state, now, callbacks);
    return;
  }

  // First to act postflop: left of dealer button
  startTurn(state, nextActingSeat(state, state.dealerSeat ?? 0), now);
}

function runoutToShowdown(
  state: TableEngineState,
  now: number,
  callbacks: EngineCallbacks
): void {
  // Reveal all remaining contenders' hole cards on all-in runout
  for (const seat of state.seats) {
    if (seat && (seat.status === "active" || seat.status === "all_in") && seat.holeCards) {
      seat.revealedCards = [...seat.holeCards];
    }
  }

  resetStreetBetting(state);
  const runoutStages = countRunoutStages(state.board.length);

  if (state.board.length < 3) {
    const dealt = dealNextBoardCards(state, 3 - state.board.length);
    appendLog(state, `Flop: ${dealt.map(formatCard).join(" ")}`, "deal", now);
  }
  if (state.board.length < 4) {
    const dealt = dealNextBoardCards(state, 1);
    appendLog(state, `Turn: ${dealt.map(formatCard).join(" ")}`, "deal", now);
  }
  if (state.board.length < 5) {
    const dealt = dealNextBoardCards(state, 1);
    appendLog(state, `River: ${dealt.map(formatCard).join(" ")}`, "deal", now);
  }

  resolveShowdown(state, now, callbacks, runoutStages);
}

function resolveShowdown(
  state: TableEngineState,
  now: number,
  callbacks: EngineCallbacks,
  runoutStages = 0
): void {
  state.street = "showdown";
  state.actingSeat = null;
  state.turnDeadline = null;
  state.usingTimeBank = false;

  rebuildPots(state);

  const evaluations = new Map<number, EvaluatedHand>();
  for (const seat of state.seats) {
    if (seat && (seat.status === "active" || seat.status === "all_in") && seat.holeCards) {
      seat.revealedCards = [...seat.holeCards];
      evaluations.set(seat.seatIndex, evaluateHand([...seat.holeCards, ...state.board]));
    }
  }

  state.showdownRevealMs =
    evaluations.size >= 2
      ? Math.round(
          computeShowdownRevealMs(evaluations.size * 2, runoutStages) *
            speedFactor(state.config.gameSpeed)
        )
      : 0;

  const payouts = distributePots(
    state.pots,
    evaluations,
    state.dealerSeat ?? 0,
    state.config.maxSeats
  );

  const winners: HandWinnerInfo[] = [];
  for (const [seatIndex, amount] of payouts.entries()) {
    const seat = state.seats[seatIndex]!;
    seat.stack += amount;
    const evalResult = evaluations.get(seatIndex);
    winners.push({
      seatIndex,
      userId: seat.userId,
      displayName: seat.displayName,
      amount,
      handName: evalResult?.description,
      cards: seat.holeCards ?? undefined,
    });
    appendLog(
      state,
      `${seat.displayName} won ${amount}${evalResult ? ` with ${evalResult.description}` : ""}`,
      "pot",
      now
    );
  }

  state.winners = winners;
  applyQueuedRebuys(state, now);
  state.showWindowDeadline = getNextHandDeadline(state, now);
  syncAutoStartEligibility(state);
  const potTotal = state.pots.reduce((sum, p) => sum + p.amount, 0);
  finalizeHandStatsAndHistory(state, potTotal, now, callbacks);
}

function finalizeHandStatsAndHistory(
  state: TableEngineState,
  potTotal: number,
  now: number,
  callbacks: EngineCallbacks
): void {
  for (const userId of state.handVpipUsers) {
    if (state.ledger[userId]) {
      state.ledger[userId].vpipHands += 1;
    }
  }
  for (const userId of state.handPfrUsers) {
    if (state.ledger[userId]) {
      state.ledger[userId].pfrHands += 1;
    }
  }

  syncLedgerStacks(state);

  const summary = state.winners
    .map((w) => `${w.displayName} won ${w.amount}${w.handName ? ` (${w.handName})` : ""}`)
    .join("; ");

  const record: HandHistoryRecord = {
    handNumber: state.handNumber,
    smallBlind: state.config.smallBlind,
    bigBlind: state.config.bigBlind,
    ante: state.config.ante,
    anteType: state.config.anteType,
    potTotal,
    board: [...state.board],
    winners: state.winners.map((w) => ({ ...w })),
    summary,
    actions: [...state.handActions],
    playedAt: new Date(now).toISOString(),
    dealerSeat: state.dealerSeat ?? undefined,
    maxSeats: state.config.maxSeats,
    players: (state.handPlayers ?? []).map((player) => {
      const seat = state.seats[player.seatIndex];
      const shown =
        seat?.userId === player.userId && state.uncontestedWinnerSeat === null
          ? seat.revealedCards
          : null;
      const cards = shown?.filter((c): c is Card => c !== null);
      return cards?.length === 2 ? { ...player, cards } : { ...player };
    }),
  };

  applyHandEndRequests(state, now);
  callbacks.onHandComplete?.(record);
}

export function setShowOption(
  state: TableEngineState,
  userId: string,
  option: ShowOption,
  timestamp: number
): void {
  if (state.street !== "showdown" || state.uncontestedWinnerSeat === null) {
    throw new Error("Show/Muck controls are only available after an uncontested win");
  }
  const seat = state.seats[state.uncontestedWinnerSeat];
  if (!seat || seat.userId !== userId || !seat.holeCards) {
    throw new Error("Only the uncontested winner can choose cards to show");
  }

  seat.showOption = option;
  if (option === "muck") {
    seat.revealedCards = null;
    appendLog(state, `${seat.displayName} mucked`, "show", timestamp);
  } else if (option === "show_left") {
    seat.revealedCards = [seat.holeCards[0], null];
    appendLog(
      state,
      `${seat.displayName} showed ${formatCard(seat.holeCards[0])}`,
      "show",
      timestamp
    );
  } else if (option === "show_right") {
    seat.revealedCards = [null, seat.holeCards[1]];
    appendLog(
      state,
      `${seat.displayName} showed ${formatCard(seat.holeCards[1])}`,
      "show",
      timestamp
    );
  } else {
    seat.revealedCards = [seat.holeCards[0], seat.holeCards[1]];
    appendLog(
      state,
      `${seat.displayName} showed ${seat.holeCards.map(formatCard).join(" ")}`,
      "show",
      timestamp
    );
  }
}

/**
 * Lets a folded player show their own (previously dealt) hole cards once the
 * hand has ended. Only the owner can show, each card can be shown once, and
 * unshown cards are never exposed to anyone else.
 */
export function showFoldedCards(
  state: TableEngineState,
  userId: string,
  cardIndexes: number[],
  timestamp: number
): void {
  if (state.street !== "showdown") {
    throw new Error("You can only show cards after the hand has ended");
  }
  const seat = state.seats.find((s) => s?.userId === userId) ?? null;
  if (!seat) throw new Error("You are not seated at this table");
  if (seat.status !== "folded" || !seat.foldedCards || seat.foldedCards.length !== 2) {
    throw new Error("Only a player who folded this hand can show cards");
  }
  const indexes = Array.from(new Set(cardIndexes));
  if (indexes.length === 0 || indexes.some((i) => i !== 0 && i !== 1)) {
    throw new Error("Invalid card selection");
  }
  const revealed: (Card | null)[] = seat.revealedCards ? [...seat.revealedCards] : [null, null];
  if (indexes.some((i) => revealed[i])) {
    throw new Error("That card has already been shown");
  }
  for (const i of indexes) {
    revealed[i] = seat.foldedCards[i];
  }
  seat.revealedCards = revealed;
  const shown = indexes.sort().map((i) => seat.foldedCards![i]);
  appendLog(
    state,
    `${seat.displayName} showed ${shown.map(formatCard).join(" ")}`,
    "show",
    timestamp
  );
}

export function revealRabbitHunt(
  state: TableEngineState,
  timestamp: number
): Card[] {
  if (!state.config.rabbitHuntEnabled) {
    throw new Error("Rabbit hunting is disabled at this table");
  }
  if (state.street !== "showdown" || state.uncontestedWinnerSeat === null) {
    throw new Error("Rabbit hunting is only available when a hand ends before river showdown");
  }
  const totalAlreadyShown = state.board.length + state.rabbitHuntCards.length;
  if (totalAlreadyShown >= 5) {
    return state.rabbitHuntCards;
  }

  // All missing cards at once, burning one per street like a real deal
  const cards: Card[] = [];
  for (let shown = totalAlreadyShown; shown < 5; ) {
    const count = shown < 3 ? 3 - shown : 1;
    if (state.deck.length > count) (state.burnCards ??= []).push(state.deck.shift()!);
    cards.push(...state.deck.splice(0, count));
    shown += count;
  }
  state.rabbitHuntCards.push(...cards);
  appendLog(
    state,
    `Rabbit hunt: ${cards.map(formatCard).join(" ")}`,
    "deal",
    timestamp
  );
  return state.rabbitHuntCards;
}

export function applyTimeout(
  state: TableEngineState,
  callbacks: EngineCallbacks = {}
): void {
  const now = callbacks.now ? callbacks.now() : Date.now();
  if (state.actingSeat === null) return;
  const seat = state.seats[state.actingSeat];
  if (!seat) return;

  // If player has time bank remaining and wasn't using it yet, activate time bank
  if (!state.usingTimeBank && seat.timeBankRemaining > 0) {
    state.usingTimeBank = true;
    state.turnDeadline = now + seat.timeBankRemaining * 1000;
    appendLog(
      state,
      `${seat.displayName} activated Time Bank (${seat.timeBankRemaining}s)`,
      "system",
      now
    );
    return;
  }

  // Time bank expired -> set to 0, auto-check if legal else auto-fold & sit out
  seat.timeBankRemaining = 0;
  const legal = getLegalActions(state, seat.seatIndex);
  if (legal?.canCheck) {
    applyAction(state, seat.seatIndex, "check", undefined, callbacks);
  } else {
    seat.sittingOut = true;
    applyAction(state, seat.seatIndex, "fold", undefined, callbacks);
    appendLog(state, `${seat.displayName} timed out and was sat out`, "system", now);
  }
}

export function sanitizeStateForViewer(
  state: TableEngineState,
  viewerUserId: string
): PublicTableState {
  const seats: (PublicSeatState | null)[] = state.seats.map((seat) => {
    if (!seat) return null;
    const isOwner = seat.userId === viewerUserId;
    let visibleCards: (Card | null)[] | null = null;
    if (isOwner && seat.holeCards) {
      visibleCards = [...seat.holeCards];
    } else if (seat.revealedCards) {
      visibleCards = [...seat.revealedCards];
    }

    return {
      seatIndex: seat.seatIndex,
      userId: seat.userId,
      displayName: seat.displayName,
      avatarUrl: seat.avatarUrl,
      companion: seat.companion ?? null,
      stack: seat.stack,
      pendingRebuyChips: seat.pendingRebuyChips ?? 0,
      betThisStreet: seat.betThisStreet,
      totalCommittedThisHand: seat.totalCommittedThisHand,
      holeCardsCount: seat.holeCards ? seat.holeCards.length : 0,
      visibleCards,
      status: seat.status,
      sittingOut: seat.sittingOut,
      timeBankRemaining: seat.timeBankRemaining,
      isConnected: seat.isConnected,
      showOption: seat.showOption,
      lastActionLabel: seat.lastActionLabel,
    };
  });

  const viewerSeat = state.seats.find((s) => s?.userId === viewerUserId);
  const legalActions =
    viewerSeat && state.actingSeat === viewerSeat.seatIndex
      ? getLegalActions(state, viewerSeat.seatIndex)
      : null;

  const canRabbitHunt =
    state.config.rabbitHuntEnabled &&
    state.street === "showdown" &&
    state.uncontestedWinnerSeat !== null &&
    state.board.length + state.rabbitHuntCards.length < 5;

  return {
    tableId: state.tableId,
    config: { ...state.config },
    pendingConfig: state.pendingConfig ? { ...state.pendingConfig } : null,
    hostId: state.hostId,
    gameStarted: Boolean(state.gameStarted),
    paused: state.paused,
    pauseAfterHand: Boolean(state.pauseAfterHand),
    endAfterHand: Boolean(state.endAfterHand),
    endedByHost: Boolean(state.endedByHost),
    handNumber: state.handNumber,
    street: state.street,
    dealerSeat: state.dealerSeat,
    sbSeat: state.sbSeat,
    bbSeat: state.bbSeat,
    actingSeat: state.actingSeat,
    turnDeadline: state.turnDeadline,
    usingTimeBank: state.usingTimeBank,
    showWindowDeadline: state.showWindowDeadline,
    board: [...state.board],
    rabbitHuntCards: [...state.rabbitHuntCards],
    burnCards: state.street === "showdown" ? [...(state.burnCards ?? [])] : [],
    showdownRevealMs: state.street === "showdown" ? (state.showdownRevealMs ?? 0) : 0,
    canRabbitHunt,
    pots: state.pots.map((p) => ({ ...p, eligibleSeats: [...p.eligibleSeats] })),
    currentBet: state.currentBet,
    seats,
    pendingRequests: [...state.pendingRequests],
    ledger: Object.values(state.ledger),
    recentLog: [...state.recentLog],
    winners: [...state.winners],
    legalActions,
    spectatorCount: state.spectatorCount,
  };
}

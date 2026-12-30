import type {
  HandHistoryAction,
  HandHistoryRecord,
  HandStreet,
  PublicSeatState,
  PublicTableState,
} from "../../shared/types.ts";

export interface ReplayFrame {
  caption: string;
  table: PublicTableState;
}

const STREETS: Array<{ street: HandStreet; name: string; cards: number }> = [
  { street: "flop", name: "Flop", cards: 3 },
  { street: "turn", name: "Turn", cards: 4 },
  { street: "river", name: "River", cards: 5 },
];
const isForced = (a: HandHistoryAction) => a.action.startsWith("post_");

/** Hands saved before stacks were recorded cannot be replayed. */
export function canReplay(hand: HandHistoryRecord): boolean {
  return (
    Boolean(hand.players?.length) &&
    hand.maxSeats !== undefined &&
    hand.actions.every((a) => a.added !== undefined)
  );
}

function describe(a: HandHistoryAction, streetBet: number, allIn: boolean): string {
  if (a.action === "fold") return "Fold";
  if (a.action === "check") return "Check";
  if (allIn) return `All-In ${streetBet}`;
  if (a.action === "call") return `Call ${a.added}`;
  return `${a.action === "bet" ? "Bet" : "Raise"} ${streetBet}`;
}

/** Rebuilds the table after every step of a finished hand. */
export function buildReplay(hand: HandHistoryRecord): ReplayFrame[] {
  if (!canReplay(hand)) return [];

  const seats: (PublicSeatState | null)[] = Array.from({ length: hand.maxSeats! }, () => null);
  for (const p of hand.players!) {
    seats[p.seatIndex] = {
      seatIndex: p.seatIndex,
      userId: p.userId,
      displayName: p.displayName,
      avatarUrl: p.avatarUrl ?? null,
      stack: p.startStack,
      betThisStreet: 0,
      totalCommittedThisHand: 0,
      holeCardsCount: 2,
      visibleCards: p.cards ?? null,
      status: "active",
      sittingOut: false,
      timeBankRemaining: 0,
      isConnected: true,
      showOption: "muck",
    };
  }

  const blind = (type: HandHistoryAction["action"]) =>
    hand.actions.find((a) => a.action === type)?.seatIndex ?? null;
  const frames: ReplayFrame[] = [];
  let pot = 0;
  let street: HandStreet = "preflop";
  let boardCount = 0;
  let actingSeat: number | null = null;

  const push = (caption: string, over: Partial<PublicTableState> = {}) => {
    frames.push({
      caption,
      table: {
        tableId: "replay",
        config: {
          name: `Hand #${hand.handNumber}`,
          smallBlind: hand.smallBlind,
          bigBlind: hand.bigBlind,
          ante: hand.ante,
          anteType: hand.anteType,
          minBuyIn: 0,
          maxBuyIn: 0,
          maxSeats: hand.maxSeats!,
          turnTimerSeconds: 30,
          timeBankSeconds: 0,
          rabbitHuntEnabled: false,
          hasPassword: false,
        },
        pendingConfig: null,
        hostId: "",
        gameStarted: true,
        paused: false,
        handNumber: hand.handNumber,
        street,
        dealerSeat: hand.dealerSeat ?? null,
        sbSeat: blind("post_sb"),
        bbSeat: blind("post_bb"),
        actingSeat,
        turnDeadline: null,
        usingTimeBank: false,
        showWindowDeadline: null,
        board: hand.board.slice(0, boardCount),
        rabbitHuntCards: [],
        burnCards: [],
        showdownRevealMs: 0,
        canRabbitHunt: false,
        pots: pot > 0 ? [{ amount: pot, eligibleSeats: [] }] : [],
        currentBet: Math.max(0, ...seats.map((s) => s?.betThisStreet ?? 0)),
        seats: seats.map((s) => (s ? { ...s } : null)),
        pendingRequests: [],
        ledger: [],
        recentLog: [],
        winners: [],
        legalActions: null,
        spectatorCount: 0,
        // Replays are read-only: this hides the "Sit" buttons
        tableStatus: "inactive",
        ...over,
      },
    });
  };

  const dealUpTo = (target: HandStreet | null) => {
    for (const next of STREETS) {
      if (next.cards <= boardCount || next.cards > hand.board.length) continue;
      street = next.street;
      boardCount = next.cards;
      actingSeat = null;
      for (const s of seats) {
        if (!s) continue;
        s.betThisStreet = 0;
        if (s.status === "active") s.lastActionLabel = undefined;
      }
      push(next.name);
      if (next.street === target) return;
    }
  };

  const pay = (a: HandHistoryAction) => {
    const seat = seats[a.seatIndex];
    if (!seat) return null;
    const added = a.added ?? 0;
    seat.stack -= added;
    seat.totalCommittedThisHand += added;
    if (a.action !== "post_ante") seat.betThisStreet += added;
    if (seat.stack === 0) seat.status = "all_in";
    pot += added;
    return seat;
  };

  hand.actions.filter(isForced).forEach(pay);
  push("Blinds posted");

  for (const a of hand.actions) {
    if (isForced(a)) continue;
    if (a.street !== street) dealUpTo(a.street);
    const seat = pay(a);
    if (!seat) continue;
    if (a.action === "fold") seat.status = "folded";
    seat.lastActionLabel = describe(a, seat.betThisStreet, seat.status === "all_in");
    actingSeat = a.seatIndex;
    push(`${a.displayName}: ${seat.lastActionLabel}`);
  }

  // Everyone is all-in: stop once with the cards face up, before the rest of the board
  const live = seats.filter((s) => s?.status === "active" || s?.status === "all_in");
  if (live.length > 1 && live.some((s) => s?.status === "all_in") && boardCount < hand.board.length) {
    actingSeat = null;
    for (const s of seats) if (s) s.betThisStreet = 0;
    push("All-In");
  }
  dealUpTo(null);
  actingSeat = null;
  street = "showdown";
  for (const w of hand.winners) {
    const seat = seats[w.seatIndex];
    if (seat) seat.stack += w.amount;
  }
  for (const s of seats) {
    if (!s) continue;
    // The last bets are in the pot by now
    s.betThisStreet = 0;
    if (s.status !== "folded") s.lastActionLabel = undefined;
  }
  push(hand.summary, { winners: hand.winners });
  return frames;
}

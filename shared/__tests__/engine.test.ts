import { describe, expect, it } from "vitest";
import {
  applyAction as applyActionPaced,
  applyBustedRebuy,
  applyTimeout as applyTimeoutPaced,
  canStartHand,
  createInitialTableState,
  getLegalActions,
  getRebuyEligibility,
  revealRabbitHunt,
  runPendingStep,
  sanitizeStateForViewer,
  seatPlayer,
  setShowOption,
  showFoldedCards,
  standUpSeat,
  startHand as startHandPaced,
} from "../engine.ts";
import { cardCode, createDeck, formatCard, formatRank } from "../cards.ts";
import { computeShowdownRevealMs, getShowdownProgress } from "../showdown.ts";
import type { Card, TableConfig } from "../types.ts";

/** These suites test the rules, not the pacing: skip straight past every pause. */
const applyAction: typeof applyActionPaced = (state, seat, action, amount, callbacks) => {
  applyActionPaced(state, seat, action, amount, callbacks);
  runPendingStep(state, callbacks);
};
const applyTimeout: typeof applyTimeoutPaced = (state, callbacks) => {
  applyTimeoutPaced(state, callbacks);
  runPendingStep(state, callbacks);
};
const startHand: typeof startHandPaced = (state, callbacks) => {
  const started = startHandPaced(state, callbacks);
  runPendingStep(state, callbacks);
  return started;
};

function makeConfig(overrides: Partial<TableConfig> = {}): TableConfig {
  return {
    name: "Test Table",
    smallBlind: 10,
    bigBlind: 20,
    ante: 0,
    anteType: "none",
    minBuyIn: 400,
    maxBuyIn: 2000,
    maxSeats: 6,
    turnTimerSeconds: 30,
    timeBankSeconds: 60,
    rabbitHuntEnabled: true,
    hasPassword: false,
    ...overrides,
  };
}

/** Deterministic deck builder: places specific hole cards & board cards in exact deal order */
function buildDeterministicDeck(cardsInOrder: Card[]): Card[] {
  const full = createDeck();
  const used = new Set(cardsInOrder.map((c) => `${c.rank}${c.suit}`));
  const rest = full.filter((c) => !used.has(`${c.rank}${c.suit}`));
  return [...cardsInOrder, ...rest];
}

const c = (rank: Card["rank"], suit: Card["suit"]): Card => ({ rank, suit });

describe("Poker Table Engine", () => {
  it("handles heads-up blinds, action order, uncontested win, show/muck, and rabbit hunting", () => {
    const state = createInitialTableState("t1", makeConfig(), "u1");
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(state, 1, "u2", "Bob", null, 1000, 1000);

    const deck = buildDeterministicDeck([
      c(14, "s"), c(14, "h"), // Seat 0 (Dealer/SB)
      c(7, "c"), c(2, "d"),   // Seat 1 (BB)
      // Burn + Flop
      c(3, "s"), c(13, "s"), c(12, "s"), c(11, "s"),
      // Burn + Turn
      c(4, "h"), c(10, "s"),
      // Burn + River
      c(5, "d"), c(9, "s"),
    ]);

    expect(startHand(state, { now: () => 2000, shuffle: () => deck })).toBe(true);
    // Heads-up: dealer = seat 0 = SB, seat 1 = BB; SB acts first preflop
    expect(state.dealerSeat).toBe(0);
    expect(state.sbSeat).toBe(0);
    expect(state.bbSeat).toBe(1);
    expect(state.actingSeat).toBe(0);

    // Ensure sanitizeStateForViewer hides Bob's cards from Alice and vice versa
    const aliceView = sanitizeStateForViewer(state, "u1");
    expect(aliceView.seats[0]?.visibleCards).toEqual([c(14, "s"), c(14, "h")]);
    expect(aliceView.seats[1]?.visibleCards).toBeNull();
    expect(aliceView.seats[1]?.holeCardsCount).toBe(2);

    // Alice raises to 60
    applyAction(state, 0, "raise", 60, { now: () => 3000 });
    expect(state.actingSeat).toBe(1);
    expect(state.ledger["u1"].vpipHands).toBe(0); // finalized on hand end

    // Bob folds -> uncontested win for Alice
    applyAction(state, 1, "fold", undefined, { now: () => 4000 });
    expect(state.street).toBe("showdown");
    expect(state.seats[0]?.stack).toBe(1020);
    expect(state.seats[1]?.stack).toBe(980);
    expect(state.ledger["u1"].vpipHands).toBe(1);
    expect(state.ledger["u1"].pfrHands).toBe(1);

    // Show 1 card
    setShowOption(state, "u1", "show_left", 4500);
    const bobViewAfterShow = sanitizeStateForViewer(state, "u2");
    expect(bobViewAfterShow.seats[0]?.visibleCards).toEqual([c(14, "s"), null]);

    // One rabbit hunt shows the whole board that would have come, with one burn per street
    const next = [...state.deck];
    expect(revealRabbitHunt(state, 5000)).toEqual([...next.slice(1, 4), next[5], next[7]]);
    expect(sanitizeStateForViewer(state, "u2").canRabbitHunt).toBe(false);
    expect(revealRabbitHunt(state, 5100)).toHaveLength(5);
  });

  it("supports classic ante and big blind ante without affecting preflop call price", () => {
    // 1) Classic ante
    const classicState = createInitialTableState(
      "t-classic",
      makeConfig({ smallBlind: 10, bigBlind: 20, ante: 5, anteType: "classic" }),
      "u1"
    );
    seatPlayer(classicState, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(classicState, 1, "u2", "Bob", null, 1000, 1000);
    seatPlayer(classicState, 2, "u3", "Charlie", null, 1000, 1000);

    startHand(classicState, { now: () => 2000 });
    // 3 * 5 ante = 15 + 10 SB + 20 BB = 45 pot
    expect(classicState.pots[0].amount).toBe(45);
    expect(classicState.currentBet).toBe(20);
    // UTG (seat 0, since dealer=0 -> SB=1, BB=2, UTG=0) calls 20
    expect(classicState.actingSeat).toBe(0);
    const legal = getLegalActions(classicState, 0)!;
    expect(legal.callAmount).toBe(20);

    // 2) Big Blind ante
    const bbAnteState = createInitialTableState(
      "t-bbante",
      makeConfig({ smallBlind: 10, bigBlind: 20, ante: 20, anteType: "bb_ante" }),
      "u1"
    );
    seatPlayer(bbAnteState, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(bbAnteState, 1, "u2", "Bob", null, 1000, 1000);
    seatPlayer(bbAnteState, 2, "u3", "Charlie", null, 1000, 1000);

    startHand(bbAnteState, { now: () => 2000 });
    // 20 BB ante + 10 SB + 20 BB = 50 pot
    expect(bbAnteState.pots[0].amount).toBe(50);
    expect(bbAnteState.seats[2]?.stack).toBe(960);
    expect(bbAnteState.seats[2]?.betThisStreet).toBe(20); // BB's call target is still 20
  });

  it("handles incomplete all-in raise without reopening raising for players who already acted", () => {
    const state = createInitialTableState("t-inc", makeConfig(), "u1");
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);   // Dealer
    seatPlayer(state, 1, "u2", "Bob", null, 1000, 1000);     // SB (10)
    seatPlayer(state, 2, "u3", "Charlie", null, 85, 1000);   // BB (20), total 85

    startHand(state, { now: () => 2000 });
    // Seat 0 (UTG/BTN) raises to 60 (raise delta = 40, lastFullRaiseSize = 40)
    applyAction(state, 0, "raise", 60, { now: () => 2500 });
    // Seat 1 (SB) calls 60
    applyAction(state, 1, "call", undefined, { now: () => 3000 });
    // Seat 2 (BB) goes all-in for 85 (incomplete raise: +25 < 40)
    applyAction(state, 2, "all_in", undefined, { now: () => 3500 });

    // Seat 0 already acted on 60 and faces an incomplete raise to 85 -> can call or fold, CANNOT raise
    expect(state.actingSeat).toBe(0);
    const legal0 = getLegalActions(state, 0)!;
    expect(legal0.canCall).toBe(true);
    expect(legal0.callAmount).toBe(25);
    expect(legal0.canRaise).toBe(false);
  });

  it("queues pending SB/BB/Ante edits and applies them on the next hand", () => {
    const state = createInitialTableState("t-cfg", makeConfig(), "u1");
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(state, 1, "u2", "Bob", null, 1000, 1000);

    startHand(state, { now: () => 2000 });
    state.pendingConfig = {
      smallBlind: 25,
      bigBlind: 50,
      ante: 10,
      anteType: "bb_ante",
      turnTimerSeconds: 45,
      timeBankSeconds: 90,
      rabbitHuntEnabled: false,
    };

    // Current hand remains 10/20
    expect(state.config.bigBlind).toBe(20);
    applyAction(state, 0, "fold", undefined, { now: () => 3000 });

    // Next hand applies pendingConfig
    startHand(state, { now: () => 4000 });
    expect(state.config.smallBlind).toBe(25);
    expect(state.config.bigBlind).toBe(50);
    expect(state.config.ante).toBe(10);
    expect(state.config.anteType).toBe("bb_ante");
    expect(state.pendingConfig).toBeNull();
  });

  it("activates time bank on first timeout and auto-folds + sits out on second timeout", () => {
    const state = createInitialTableState("t-to", makeConfig({ turnTimerSeconds: 20, timeBankSeconds: 30 }), "u1");
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(state, 1, "u2", "Bob", null, 1000, 1000);

    startHand(state, { now: () => 1000 });
    // Seat 0 (SB) faces 10 to call; first timeout triggers time bank
    applyTimeout(state, { now: () => 21000 });
    expect(state.usingTimeBank).toBe(true);
    expect(state.actingSeat).toBe(0);

    // Second timeout expires time bank -> folds & sits out
    applyTimeout(state, { now: () => 51000 });
    expect(state.seats[0]?.sittingOut).toBe(true);
    expect(state.street).toBe("showdown");
  });

  it("does not allow auto-start until gameStarted is true and respects paused", () => {
    const state = createInitialTableState("t-start", makeConfig(), "u1");
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(state, 1, "u2", "Bob", null, 1000, 1000);

    expect(state.gameStarted).toBe(false);
    expect(canStartHand(state)).toBe(false);

    startHand(state, { now: () => 1000 });
    expect(state.gameStarted).toBe(true);
    expect(canStartHand(state)).toBe(true);

    state.paused = true;
    expect(canStartHand(state)).toBe(false);
  });

  it("keeps bb_ante dead money in the main pot when the BB goes all-in", () => {
    const state = createInitialTableState(
      "t-bb-ante-allin",
      makeConfig({ smallBlind: 10, bigBlind: 20, ante: 5, anteType: "bb_ante" }),
      "u1"
    );
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);   // BTN
    seatPlayer(state, 1, "u2", "Bob", null, 1000, 1000);     // SB
    seatPlayer(state, 2, "u3", "Charlie", null, 345, 1000);  // BB (5 ante + 340 live)

    const deck = buildDeterministicDeck([
      c(14, "s"), c(14, "h"), // Seat 0 (Alice - AA wins)
      c(2, "c"), c(3, "d"),   // Seat 1 (Bob)
      c(13, "s"), c(13, "h"), // Seat 2 (Charlie - KK loses)
      // Burn + Flop + Burn + Turn + Burn + River (low rainbow board)
      c(4, "c"), c(5, "d"), c(7, "h"), c(9, "c"),
      c(6, "s"), c(8, "d"),
      c(10, "s"), c(2, "h"),
    ]);

    startHand(state, { now: () => 2000, shuffle: () => deck });
    // UTG/BTN (seat 0) calls 20, SB (seat 1) calls 20, BB (seat 2) goes all-in for 340 live
    applyAction(state, 0, "call", undefined, { now: () => 2500 });
    applyAction(state, 1, "call", undefined, { now: () => 3000 });
    applyAction(state, 2, "all_in", undefined, { now: () => 3500 });
    applyAction(state, 0, "call", undefined, { now: () => 4000 });
    applyAction(state, 1, "call", undefined, { now: () => 4500 });

    // Check down flop/turn/river -> showdown
    applyAction(state, 1, "check", undefined, { now: () => 5000 });
    applyAction(state, 0, "check", undefined, { now: () => 5500 });
    applyAction(state, 1, "check", undefined, { now: () => 6000 });
    applyAction(state, 0, "check", undefined, { now: () => 6500 });
    applyAction(state, 1, "check", undefined, { now: () => 7000 });
    applyAction(state, 0, "check", undefined, { now: () => 7500 });

    expect(state.street).toBe("showdown");
    expect(state.pots).toEqual([{ amount: 1025, eligibleSeats: [0, 1, 2] }]);
    expect(state.winners).toHaveLength(1);
    expect(state.winners[0].seatIndex).toBe(0);
    expect(state.winners[0].amount).toBe(1025);
    expect(state.seats[2]?.stack).toBe(0);
  });

  it("disables auto-start when <= 1 active players with chips remain after showdown", () => {
    const state = createInitialTableState(
      "t-autostop",
      makeConfig({ smallBlind: 10, bigBlind: 20, nextHandDelaySeconds: 5 }),
      "u1"
    );
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(state, 1, "u2", "Bob", null, 200, 1000);

    const deck = buildDeterministicDeck([
      c(14, "s"), c(14, "h"), // Alice AA
      c(2, "c"), c(3, "d"),   // Bob 23
      c(4, "c"), c(5, "d"), c(7, "h"), c(9, "c"),
      c(6, "s"), c(8, "d"),
      c(10, "s"), c(2, "h"),
    ]);

    startHand(state, { now: () => 2000, shuffle: () => deck });
    expect(state.gameStarted).toBe(true);
    applyAction(state, 0, "all_in", undefined, { now: () => 2500 });
    applyAction(state, 1, "call", undefined, { now: () => 3000 });

    // Bob busts (0 chips left) -> only 1 player with chips remains -> auto-start turns off
    expect(state.street).toBe("showdown");
    expect(state.seats[1]?.stack).toBe(0);
    expect(state.gameStarted).toBe(false);
    expect(state.showWindowDeadline).toBeNull();
  });

  it("only allows rebuy when busted (0 stack) and not mid-hand", () => {
    const state = createInitialTableState(
      "t-rebuy-busted-only",
      makeConfig({ smallBlind: 10, bigBlind: 20, minBuyIn: 400, maxBuyIn: 2000, nextHandDelaySeconds: 5 }),
      "u1"
    );
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(state, 1, "u2", "Bob", null, 200, 1000);
    seatPlayer(state, 2, "u3", "Charlie", null, 1200, 1000);

    // Seated with chips (> 0 stack) -> rejected as stale
    const withChips = getRebuyEligibility(state, "u2");
    expect(withChips.allowed).toBe(false);
    if (!withChips.allowed) expect(withChips.stale).toBe(true);

    const deck = buildDeterministicDeck([
      c(14, "s"), c(14, "h"), // Alice AA
      c(2, "c"), c(3, "d"),   // Bob 23
      c(13, "c"), c(13, "d"), // Charlie KK
      c(4, "c"), c(5, "d"), c(7, "h"), c(9, "c"),
      c(6, "s"), c(8, "d"),
      c(10, "s"), c(2, "h"),
    ]);

    startHand(state, { now: () => 2000, shuffle: () => deck });
    // Alice (UTG/BTN) all-in, Bob (SB) calls all-in -> Bob now has 0 stack mid-hand
    applyAction(state, 0, "all_in", undefined, { now: () => 2100 });
    applyAction(state, 1, "call", undefined, { now: () => 2200 });

    // While Charlie still has to act (preflop active hand), Bob cannot rebuy mid-hand
    const midHand = getRebuyEligibility(state, "u2");
    expect(midHand.allowed).toBe(false);
    if (!midHand.allowed) expect(midHand.stale).toBe(false);
    expect(() => applyBustedRebuy(state, "u2", 600, 2250)).toThrow(
      "Cannot rebuy while a hand is in progress"
    );

    // Charlie calls -> showdown -> Bob busts with 0 chips -> rebuy is allowed!
    applyAction(state, 2, "call", undefined, { now: () => 2300 });
    expect(state.street).toBe("showdown");
    expect(state.seats[1]?.stack).toBe(0);

    const atShowdown = getRebuyEligibility(state, "u2");
    expect(atShowdown.allowed).toBe(true);
    applyBustedRebuy(state, "u2", 600, 2400);
    expect(state.seats[1]?.stack).toBe(600);
    expect(state.ledger["u2"].totalBuyIn).toBe(800);

    // Start next hand -> Bob sits out scenario? First verify while Alice & Charlie play a hand,
    // a busted sitting_out player (make Bob 0 stack & sitting_out) can rebuy cleanly as waiting_next_hand.
    state.seats[1]!.stack = 0;
    state.seats[1]!.sittingOut = true;
    state.seats[1]!.status = "sitting_out";
    startHand(state, { now: () => 3000, shuffle: () => deck });
    expect(state.street).toBe("preflop");
    expect(getRebuyEligibility(state, "u2").allowed).toBe(true);
    applyBustedRebuy(state, "u2", 500, 3100);
    expect(state.seats[1]?.stack).toBe(500);
    expect(state.seats[1]?.status).toBe("waiting_next_hand");
    expect(state.seats[1]?.sittingOut).toBe(false);
  });

  it("removes pending rebuy requests when a player stands up", () => {
    const state = createInitialTableState("t-standup-prune", makeConfig(), "u1");
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(state, 1, "u2", "Bob", null, 500, 1000);
    state.pendingRequests.push(
      {
        id: "r1",
        type: "rebuy",
        userId: "u2",
        displayName: "Bob",
        avatarUrl: null,
        seatIndex: 1,
        amount: 400,
        createdAt: 1500,
      },
      {
        id: "r2",
        type: "seat",
        userId: "u3",
        displayName: "Charlie",
        avatarUrl: null,
        seatIndex: 2,
        amount: 600,
        createdAt: 1600,
      }
    );

    standUpSeat(state, 1, 2000, "stood up");
    expect(state.seats[1]).toBeNull();
    expect(state.pendingRequests.map((r) => r.id)).toEqual(["r2"]);
  });
});

describe("Showdown reveal & burn cards", () => {
  it("records burn cards, exposes them only at showdown and extends the next-hand deadline", () => {
    const state = createInitialTableState("t-burn", makeConfig({ nextHandDelaySeconds: 6 }), "u1");
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(state, 1, "u2", "Bob", null, 1000, 1000);

    const deck = buildDeterministicDeck([
      c(14, "s"), c(14, "h"),
      c(7, "c"), c(2, "d"),
      c(3, "s"), c(13, "s"), c(12, "s"), c(11, "s"), // burn + flop
      c(4, "h"), c(10, "s"), // burn + turn
      c(5, "d"), c(9, "s"), // burn + river
    ]);

    startHand(state, { now: () => 1000, shuffle: () => deck });
    applyAction(state, 0, "call", undefined, { now: () => 1100 });
    applyAction(state, 1, "check", undefined, { now: () => 1200 });

    expect(sanitizeStateForViewer(state, "u1").burnCards).toEqual([]);

    for (const t of [1300, 1400, 1500, 1600, 1700, 1800]) {
      const acting = state.actingSeat;
      expect(acting).not.toBeNull();
      applyAction(state, acting!, "check", undefined, { now: () => t });
    }

    expect(state.street).toBe("showdown");
    const view = sanitizeStateForViewer(state, "u2");
    expect(view.burnCards).toEqual([c(3, "s"), c(4, "h"), c(5, "d")]);
    expect(view.board).toHaveLength(5);
    // 2 contenders * 2 hole cards, no runout stages
    expect(view.showdownRevealMs).toBe(300 + 4 * 450 + 600);
    expect(state.showWindowDeadline).toBe(1800 + view.showdownRevealMs + 6000);
  });

  it("adds runout stages to the reveal time on all-in showdowns", () => {
    const state = createInitialTableState("t-allin", makeConfig({ nextHandDelaySeconds: 6 }), "u1");
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(state, 1, "u2", "Bob", null, 1000, 1000);

    const deck = buildDeterministicDeck([
      c(14, "s"), c(14, "h"),
      c(7, "c"), c(2, "d"),
      c(3, "s"), c(13, "s"), c(12, "s"), c(11, "s"),
      c(4, "h"), c(10, "s"),
      c(5, "d"), c(9, "s"),
    ]);

    startHand(state, { now: () => 1000, shuffle: () => deck });
    applyAction(state, 0, "all_in", undefined, { now: () => 1100 });
    applyAction(state, 1, "call", undefined, { now: () => 1200 });

    expect(state.street).toBe("showdown");
    // time to read the odds, then flop + turn + river = 3 stages
    expect(state.showdownRevealMs).toBe(300 + 4 * 450 + 2000 + 3 * 2000 + 600);
    expect(state.burnCards).toHaveLength(3);
  });
});

describe("Rank labels", () => {
  it("displays ten as 10 while keeping the internal code", () => {
    expect(formatRank(10)).toBe("10");
    expect(formatCard(c(10, "s"))).toBe("10♠");
    expect(formatCard(c(14, "d"))).toBe("A♦");
    expect(cardCode(c(10, "s"))).toBe("Ts");
  });
});

describe("Folded players showing cards", () => {
  function setupFolded() {
    const state = createInitialTableState("t-show", makeConfig(), "u1");
    seatPlayer(state, 0, "u1", "Alice", null, 1000, 1000);
    seatPlayer(state, 1, "u2", "Bob", null, 1000, 1000);
    const deck = buildDeterministicDeck([
      c(10, "s"), c(13, "d"), // seat 0 (dealer/SB)
      c(7, "c"), c(2, "d"), // seat 1
      c(3, "s"), c(13, "s"), c(12, "s"), c(11, "s"),
      c(4, "h"), c(10, "h"),
      c(5, "d"), c(9, "s"),
    ]);
    startHand(state, { now: () => 1000, shuffle: () => deck });
    return state;
  }

  it("lets only the folded owner show their own cards after the hand ends", () => {
    const state = setupFolded();

    // Alice (SB, acts first) folds -> Bob wins uncontested, hand ends
    expect(() => showFoldedCards(state, "u1", [0], 1100)).toThrow(); // hand still running
    applyAction(state, 0, "fold", undefined, { now: () => 1200 });
    expect(state.street).toBe("showdown");

    // Folded cards are not exposed to others before they are shown
    expect(sanitizeStateForViewer(state, "u2").seats[0]?.visibleCards).toBeNull();

    // Not owner / not folded / bad index are rejected
    expect(() => showFoldedCards(state, "u2", [0], 1300)).toThrow(); // winner did not fold
    expect(() => showFoldedCards(state, "ghost", [0], 1300)).toThrow();
    expect(() => showFoldedCards(state, "u1", [2], 1300)).toThrow();
    expect(() => showFoldedCards(state, "u1", [], 1300)).toThrow();

    // Show only the first card
    showFoldedCards(state, "u1", [0], 1400);
    const bobView = sanitizeStateForViewer(state, "u2");
    expect(bobView.seats[0]?.visibleCards).toEqual([c(10, "s"), null]);
    expect(state.recentLog.at(-1)?.text).toBe("Alice showed 10♠");

    // Same card cannot be shown twice; the other card still can
    expect(() => showFoldedCards(state, "u1", [0], 1500)).toThrow();
    showFoldedCards(state, "u1", [1], 1600);
    expect(sanitizeStateForViewer(state, "u2").seats[0]?.visibleCards).toEqual([
      c(10, "s"),
      c(13, "d"),
    ]);

    // New hand wipes the shown state
    state.street = "idle";
    state.gameStarted = true;
    startHand(state, { now: () => 5000, shuffle: () => buildDeterministicDeck([]) });
    expect(state.seats[0]?.foldedCards ?? null).toBeNull();
    expect(state.seats[0]?.revealedCards ?? null).toBeNull();
  });
});

describe("All-in odds pause", () => {
  it("shows every hand for two seconds before the next board card", () => {
    // Two opponents' cards flip by 300 + 2 * 450 ms; the flop is already out
    const holeCardsDone = 1200;
    expect(getShowdownProgress(holeCardsDone, 2, 3, 5)).toMatchObject({ revealedSlots: 2, boardCount: 3 });
    expect(getShowdownProgress(holeCardsDone + 1999, 2, 3, 5).boardCount).toBe(3);
    expect(getShowdownProgress(holeCardsDone + 2000, 2, 3, 5).boardCount).toBe(4);
    // The server waits at least as long as the reveal takes
    expect(getShowdownProgress(computeShowdownRevealMs(2, 2), 2, 3, 5).done).toBe(true);
    expect(getShowdownProgress(computeShowdownRevealMs(2, 2) - 1, 2, 3, 5).done).toBe(false);
    // An ordinary showdown on the river has nothing to wait for
    expect(computeShowdownRevealMs(2, 0)).toBe(1800);
  });
});

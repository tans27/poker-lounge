import type { Card, PublicTableState } from "../../shared/types.ts";

/** Card as a number 0-51: rank (2 = 0 … ace = 12) * 4 + suit. */
const SUITS = "shdc";
const toInt = (c: Card) => (c.rank - 2) * 4 + SUITS.indexOf(c.suit);

/** Highest rank of a straight in a 13-bit rank mask, or -1. The wheel (A-5) ends at the five. */
function straightHigh(mask: number): number {
  for (let high = 12; high >= 4; high--) {
    if (((mask >> (high - 4)) & 31) === 31) return high;
  }
  return (mask & 0b1000000001111) === 0b1000000001111 ? 3 : -1;
}

/** The highest n ranks of a mask, packed in base 16. */
function top(mask: number, n: number): number {
  let out = 0;
  for (let r = 12; r >= 0 && n > 0; r--) {
    if ((mask >> r) & 1) {
      out = out * 16 + r;
      n--;
    }
  }
  return out;
}

const counts = new Uint8Array(13);
const suitMasks = new Uint16Array(4);
const suitCounts = new Uint8Array(4);
const HAND = 16 ** 5;

/** Strength of the best five of seven cards. Only good for comparing: higher wins, equal splits. */
export function score7(cards: ArrayLike<number>): number {
  counts.fill(0);
  suitMasks.fill(0);
  suitCounts.fill(0);
  let mask = 0;
  for (let i = 0; i < 7; i++) {
    const rank = cards[i] >> 2;
    const suit = cards[i] & 3;
    counts[rank]++;
    suitMasks[suit] |= 1 << rank;
    suitCounts[suit]++;
    mask |= 1 << rank;
  }
  let flush = 0;
  for (let s = 0; s < 4; s++) if (suitCounts[s] >= 5) flush = suitMasks[s];
  if (flush) {
    const high = straightHigh(flush);
    if (high >= 0) return 8 * HAND + high;
  }

  let quad = -1;
  let trips = -1;
  let pair = -1;
  let pair2 = -1;
  for (let r = 12; r >= 0; r--) {
    if (counts[r] === 4) quad = r;
    else if (counts[r] === 3 && trips < 0) trips = r;
    else if (counts[r] >= 2) {
      if (pair < 0) pair = r;
      else if (pair2 < 0) pair2 = r;
    }
  }
  if (quad >= 0) return 7 * HAND + quad * 16 + top(mask & ~(1 << quad), 1);
  if (trips >= 0 && pair >= 0) return 6 * HAND + trips * 16 + pair;
  if (flush) return 5 * HAND + top(flush, 5);
  const high = straightHigh(mask);
  if (high >= 0) return 4 * HAND + high;
  if (trips >= 0) return 3 * HAND + trips * 256 + top(mask & ~(1 << trips), 2);
  if (pair2 >= 0) {
    return 2 * HAND + pair * 256 + pair2 * 16 + top(mask & ~(1 << pair) & ~(1 << pair2), 1);
  }
  if (pair >= 0) return HAND + pair * 4096 + top(mask & ~(1 << pair), 3);
  return top(mask, 5);
}

const SAMPLES = 20_000;
const SAMPLES_PER_STEP = 200;

/**
 * Share of the pot each hand wins on average (0-1, sums to 1; a split counts for its part).
 * Exact once the flop is out. Before that it plays 20,000 random boards, always the same
 * ones for the same cards, so everyone at the table sees the same number.
 */
export function computeEquity(hands: Card[][], board: Card[]): number[] {
  const steps = equitySteps(hands, board);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** The same in small steps, for callers that must not block the screen. */
export function* equitySteps(hands: Card[][], board: Card[]): Generator<undefined, number[]> {
  const holes = hands.map((h) => h.map(toInt));
  const known = board.map(toInt);
  const used = new Set([...known, ...holes.flat()]);
  const deck: number[] = [];
  for (let c = 0; c < 52; c++) if (!used.has(c)) deck.push(c);

  const missing = 5 - known.length;
  const shares = hands.map(() => 0);
  const scores = hands.map(() => 0);
  const seven = new Uint8Array(7);
  known.forEach((c, i) => (seven[i] = c));
  let boards = 0;

  const play = () => {
    let best = -1;
    let ties = 0;
    for (let h = 0; h < holes.length; h++) {
      seven[5] = holes[h][0];
      seven[6] = holes[h][1];
      const score = score7(seven);
      scores[h] = score;
      if (score > best) {
        best = score;
        ties = 1;
      } else if (score === best) ties++;
    }
    for (let h = 0; h < holes.length; h++) if (scores[h] === best) shares[h] += 1 / ties;
    boards++;
  };

  if (missing <= 2) {
    const deal = (slot: number, from: number) => {
      if (slot === 5) return play();
      for (let i = from; i < deck.length; i++) {
        seven[slot] = deck[i];
        deal(slot + 1, i + 1);
      }
    };
    deal(known.length, 0);
  } else {
    let seed = 2166136261;
    for (const c of [...holes.flat(), ...known]) seed = Math.imul(seed ^ (c + 1), 16777619);
    const random = () => {
      // mulberry32
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let n = 0; n < SAMPLES; n++) {
      for (let i = 0; i < missing; i++) {
        const j = i + Math.floor(random() * (deck.length - i));
        const card = deck[j];
        deck[j] = deck[i];
        deck[i] = card;
        seven[known.length + i] = card;
      }
      play();
      if (n % SAMPLES_PER_STEP === SAMPLES_PER_STEP - 1) yield;
    }
  }
  return shares.map((s) => s / boards);
}

export interface AllInHands {
  seats: number[];
  hands: Card[][];
}

function faceUpHands(table: PublicTableState) {
  const live = table.seats.filter((s) => s?.status === "active" || s?.status === "all_in");
  const known: AllInHands = { seats: [], hands: [] };
  for (const seat of live) {
    const cards = seat!.visibleCards?.filter((c) => c !== null) ?? [];
    if (cards.length !== 2) continue;
    known.seats.push(seat!.seatIndex);
    known.hands.push(cards);
  }
  return { live, known };
}

/**
 * The hands to compare once nobody has to act and every live hand is face up: from the call
 * of an all-in, or from the showdown, until the next hand.
 */
export function getAllInHands(table: PublicTableState): AllInHands | null {
  if (table.actingSeat !== null) return null;
  const { live, known } = faceUpHands(table);
  if (live.length < 2) return null;
  return known.seats.length === live.length ? known : null;
}

/**
 * Replays compare the hands at every step, up to the result. Cards of players who fold
 * later were never shown, so only the hands that reached the showdown take part.
 */
export function getReplayHands(table: PublicTableState): AllInHands | null {
  const { known } = faceUpHands(table);
  return known.seats.length >= 2 ? known : null;
}

/** "<1%" and ">99%" instead of a false 0% or 100%. */
export function formatEquity(share: number): string {
  if (share > 0 && share < 0.01) return "<1%";
  if (share < 1 && share > 0.99) return ">99%";
  return `${Math.round(share * 100)}%`;
}

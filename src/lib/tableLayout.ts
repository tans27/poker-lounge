/**
 * Seat geometry. The layout follows the space the table really has (not the
 * window width), so it also fits phones held sideways and split screens.
 */
export type TableLayoutMode = "portrait" | "landscape" | "regular";

export interface SeatAnchor {
  /** Percent of the table's width / height. */
  left: number;
  top: number;
}

export interface TableLayout {
  mode: TableLayoutMode;
  /** Small seats and cards. */
  compact: boolean;
  /** Size the table is drawn at, before scaling. */
  width: number;
  height: number;
  scale: number;
  /** Centre of the board. */
  center: SeatAnchor;
  seats: SeatAnchor[];
  /** Opponents' seats when compact: a name box with the cards tucked in behind it. */
  seat: SeatSize;
  /** The viewer's own seat when compact: the same, with bigger cards. */
  heroSeat: SeatSize;
}

export interface SeatSize {
  width: number;
  /** Height of the name box. */
  panel: number;
  /** How much of the cards shows above the name box. */
  peek: number;
  /** Width of a face-down card. */
  card: number;
}

/** Card widths in px (height is 1.4x). */
export const CARD_WIDTHS = {
  compact: { xs: 28, md: 46, hero: 58 },
  regular: { xs: 36, md: 72, hero: 84 },
} as const;

const SEAT: SeatSize = { width: 84, panel: 44, peek: 24, card: 28 };
/** On tall phones more of each card shows. */
const SEAT_ROOMY: SeatSize = { width: 84, panel: 44, peek: 34, card: 32 };
const HERO_SEAT: SeatSize = { width: 116, panel: 44, peek: 54, card: 58 };
const ROOMY_HEIGHT = 560;

const REGULAR = { width: 800, height: 500, maxWidth: 1024, maxHeight: 680 };
const MAX_UPSCALE = 1.35;

/** Seat centres in px on the smallest size where nothing overlaps. */
interface Preset {
  width: number;
  height: number;
  maxWidth: number;
  maxHeight: number;
  board: number;
  hero: number;
  top: number;
  sideX: number;
}

/**
 * A tall table with the seats on its rim: one or two at the top, the others down both
 * sides. The board has the full width in the middle, between two side rows.
 */
const PORTRAIT: Preset = {
  width: 378, height: 500, maxWidth: 430, maxHeight: 820,
  board: 236, hero: 433, top: 36, sideX: 44,
};
const LANDSCAPE: Preset = {
  width: 480, height: 342, maxWidth: 720, maxHeight: 460,
  board: 152, hero: 275, top: 36, sideX: 44,
};

/** Side rows from the top down, by how many there are. */
const PORTRAIT_ROWS: number[][] = [[], [144], [144, 340], [144, 320, 414], [50, 144, 320, 414]];
const LANDSCAPE_ROWS: number[][] = [[], [138], [138, 266]];

/** X centres of the top row, in percent. */
const TOP_ROW: number[][] = [
  [],
  [50],
  [25, 75],
  [17, 50, 83],
  [14, 38, 62, 86],
  [9.2, 29.6, 50, 70.4, 90.8],
];

function sideRowCount(mode: "portrait" | "landscape", maxSeats: number): number {
  if (mode === "portrait") return Math.max(0, Math.ceil((maxSeats - 1) / 2) - 1);
  return maxSeats <= 2 ? 0 : maxSeats <= 5 ? 1 : 2;
}

function presetSeats(p: Preset, mode: "portrait" | "landscape", maxSeats: number): SeatAnchor[] {
  const rows = (mode === "portrait" ? PORTRAIT_ROWS : LANDSCAPE_ROWS)[sideRowCount(mode, maxSeats)];
  const sideLeft = (p.sideX / p.width) * 100;
  const y = (px: number) => (px / p.height) * 100;
  const top = TOP_ROW[maxSeats - 1 - rows.length * 2];
  // Clockwise from the viewer: up the left side, along the top, down the right
  return [
    { left: 50, top: y(p.hero) },
    ...[...rows].reverse().map((r) => ({ left: sideLeft, top: y(r) })),
    ...top.map((left) => ({ left, top: y(p.top) })),
    ...rows.map((r) => ({ left: 100 - sideLeft, top: y(r) })),
  ];
}

function regularSeats(maxSeats: number): SeatAnchor[] {
  return Array.from({ length: maxSeats }, (_, i) => {
    const angle = Math.PI / 2 + (i / maxSeats) * Math.PI * 2;
    return { left: 50 + 43 * Math.cos(angle), top: 46.5 + 34.5 * Math.sin(angle) };
  });
}

export function computeTableLayout(
  availableWidth: number,
  availableHeight: number,
  maxSeats: number
): TableLayout {
  if (availableWidth >= REGULAR.width && availableHeight >= REGULAR.height) {
    return {
      mode: "regular",
      compact: false,
      width: Math.min(availableWidth, REGULAR.maxWidth),
      height: Math.min(availableHeight, REGULAR.maxHeight),
      scale: 1,
      center: { left: 50, top: 43 },
      seats: regularSeats(maxSeats),
      seat: SEAT,
      heroSeat: HERO_SEAT,
    };
  }

  const mode = availableWidth < availableHeight * 0.95 ? "portrait" : "landscape";
  const preset = mode === "landscape" ? LANDSCAPE : PORTRAIT;
  const scale = Math.max(
    0.3,
    Math.min(MAX_UPSCALE, availableWidth / preset.width, availableHeight / preset.height)
  );
  const height = Math.max(preset.height, Math.min(preset.maxHeight, availableHeight / scale));
  return {
    mode,
    compact: true,
    width: Math.max(preset.width, Math.min(preset.maxWidth, availableWidth / scale)),
    height,
    scale,
    center: { left: 50, top: (preset.board / preset.height) * 100 },
    seats: presetSeats(preset, mode, maxSeats),
    seat: mode === "portrait" && height >= ROOMY_HEIGHT ? SEAT_ROOMY : SEAT,
    heroSeat: HERO_SEAT,
  };
}

/** A companion's place, from the centre of the seat, when compact. */
export interface CompanionPlace {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * On phones a companion stands behind the name box: beside an opponent's cards, on the
 * side away from them, and to the left of the viewer's own.
 */
export function companionPlace(pos: SeatAnchor, isHero: boolean, layout: TableLayout): CompanionPlace {
  if (isHero) {
    const { width, panel, peek } = layout.heroSeat;
    const size = { width: 38, height: 45 };
    return { x: -(width + size.width) / 2 - 1, y: (panel + peek - size.height) / 2, ...size };
  }
  const { width, panel, peek } = layout.seat;
  const half = (panel + peek) / 2;
  const behind = 2;
  // Up to the bet of the player above, or the edge of the table
  const height = Math.min(peek + behind + 6, (pos.top / 100) * layout.height + half - panel + behind);
  const size = { width: height * (80 / 94), height };
  const x = (width - size.width) / 2;
  return { x: pos.left > 55 ? -x : x, y: half - panel + behind - height / 2, ...size };
}

/** Where a chat bubble goes, in px from the middle of the top edge of its seat. */
export interface ChatPlace {
  left: number;
  top: number;
  width: number;
  height: number;
  lines: 1 | 2;
  /** The side of the bubble that faces the seat. */
  tail: "top" | "bottom" | "left" | "right";
}

interface Rect {
  l: number;
  t: number;
  r: number;
  b: number;
  /** How bad it is to cover it. */
  weight: number;
}

/** Bets, winnings and odds hang this far below a name box. */
const UNDER_SEAT = 19;

/** What a wide-table seat takes: cards above a name box. */
const WIDE_SEAT = { width: 132, cards: 72, peek: 52, panel: 61 };
const WIDE_HERO = { width: 172, cards: 172, peek: 122, panel: 80 };

/** Text sizes of a chat bubble, and how wide it may be. */
const CHAT_TEXT = {
  compact: { char: 6.8, line: 16, widths: [126, 110, 94, 78, 62] },
  regular: { char: 7.2, line: 17, widths: [206, 176, 146, 116, 90] },
} as const;

/**
 * The free spot next to a seat for what its player says. Every part of a seat says something
 * (action, cards, stack, bet, dealer button), so the bubble goes beside, above or below it,
 * wherever it covers the least of this seat, the others, the board and the bubbles already
 * there. On wide tables it may tuck in over the name box, right beside the cards.
 */
export function chatPlace(
  layout: TableLayout,
  seatIndex: number,
  text: string,
  others: Array<{ seatIndex: number; place: ChatPlace }> = [],
  hasCompanion = true
): ChatPlace {
  const rects: Rect[] = [];
  const add = (l: number, t: number, w: number, h: number, weight: number) =>
    rects.push({ l, t, r: l + w, b: t + h, weight });
  const { compact } = layout;
  const corner = (i: number) => {
    const { width, panel, peek } = compact
      ? i === 0
        ? layout.heroSeat
        : layout.seat
      : i === 0
        ? WIDE_HERO
        : WIDE_SEAT;
    const middle = (layout.seats[i].left / 100) * layout.width;
    const top = (layout.seats[i].top / 100) * layout.height - (panel + peek) / 2;
    return { middle, left: middle - width / 2, top, width, height: panel + peek };
  };
  layout.seats.forEach((pos, i) => {
    const s = corner(i);
    if (!compact) {
      if (i === 0) {
        add(s.left - 10, s.top, s.width + 20, s.height + 10, 10);
        add(s.left + s.width, s.top + s.height - 72, 84, 72, 5); // Companion
        add(s.middle - 32, s.top - 24, 64, 24, 5); // Bet
        return;
      }
      add(s.middle - WIDE_SEAT.cards / 2, s.top, WIDE_SEAT.cards, WIDE_SEAT.peek, 10);
      add(s.left, s.top + WIDE_SEAT.peek, s.width, WIDE_SEAT.panel + 10, 10);
      add(s.left + s.width - 34, s.top + 4, 42, 50, 6); // Companion
      add(s.left - 5, s.top + 31, 22, 22, 3); // Portrait
      add(s.middle - 32, s.top - 25, 64, 24, 2); // Winnings
      const vx = (layout.center.left - pos.left) * 1.7;
      const vy = layout.center.top - pos.top;
      const length = Math.hypot(vx, vy) || 1;
      const y = (pos.top / 100) * layout.height + (vy / length) * 72;
      add(s.middle + (vx / length) * 146 - 30, y - 12, 60, 24, 4); // Bet
      return;
    }
    add(s.left, s.top, s.width, s.height + UNDER_SEAT, 10);
    if (i === 0) {
      add(s.left - 40, s.top + s.height - 48, 40, 48, 5); // Companion
      add(s.left + s.width / 2 - 26, s.top - 22, 52, 20, 5); // Bet
    } else {
      const panelMiddle = s.top + layout.seat.peek + layout.seat.panel / 2;
      add(pos.left > 55 ? s.left - 14 : s.left + s.width, panelMiddle - 10, 14, 20, 3); // Dealer button
    }
  });
  const middle = layout.width / 2;
  const card = compact ? CARD_WIDTHS.compact.md : CARD_WIDTHS.regular.md;
  const boardWidth = card * 5 + (compact ? 16 : 32);
  const boardTop = (layout.center.top / 100) * layout.height - card * 0.7;
  const boardBottom = boardTop + card * 1.4;
  add(middle - boardWidth / 2, boardTop, boardWidth, card * 1.4, 5);
  add(middle - 50, boardTop - 26, 100, 26, 3); // Pot
  add(middle - (compact ? 102 : 140), boardBottom, compact ? 204 : 280, 48, 0.3); // Result and buttons

  for (const { seatIndex: i, place } of others) {
    const s = corner(i);
    add(s.middle + place.left - 3, s.top + place.top - 3, place.width + 6, place.height + 6, 5);
  }

  const seat = corner(seatIndex);
  const bottom = seat.top + seat.height;
  // What the bubble stands against on either side
  const edgeRight = compact
    ? seat.left + seat.width
    : hasCompanion
      ? seat.left + seat.width + 8
      : seat.middle + WIDE_SEAT.cards / 2;
  const edgeLeft = compact ? seat.left : seat.middle - WIDE_SEAT.cards / 2;
  const style = CHAT_TEXT[compact ? "compact" : "regular"];
  const level = seat.top + (compact ? layout.seat.peek : WIDE_SEAT.peek) / 2;
  const textWidth = Math.max(8, text.length * style.char);
  let best: ChatPlace | null = null;
  let bestCost = Infinity;

  const consider = (
    left: number,
    top: number,
    size: Pick<ChatPlace, "width" | "height" | "lines">,
    tail: ChatPlace["tail"],
    penalty: number
  ) => {
    const r = left + size.width;
    const b = top + size.height;
    if (left < 0 || top < 0 || r > layout.width || b > layout.height) return;
    let cost = penalty;
    for (const o of rects) {
      const w = Math.min(r, o.r) - Math.max(left, o.l);
      const h = Math.min(b, o.b) - Math.max(top, o.t);
      if (w > 0 && h > 0) cost += w * h * o.weight;
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = { left: left - seat.middle, top: top - seat.top, ...size, tail };
    }
  };

  for (const maxWidth of style.widths) {
    for (const lines of [1, 2] as const) {
      const room = (maxWidth - 16) * lines;
      const width = Math.min(maxWidth, Math.ceil(textWidth) + 16);
      const size = { width, height: 8 + style.line * lines, lines };
      // Cut text is worse than a bubble a little further away
      const base = Math.max(0, Math.min(textWidth, style.widths[0] * 1.75) - room) * 0.4 + lines * 2;
      // Beside the seat, level with the cards if possible
      for (let top = seat.top + 14 - size.height; top <= bottom - 14; top += 2) {
        const away = Math.abs(top + size.height / 2 - level);
        consider(edgeRight + 6, top, size, "left", base + away * 0.3);
        consider(edgeLeft - 6 - width, top, size, "right", base + away * 0.3);
      }
      for (let left = seat.left - width; left <= seat.left + seat.width; left += 2) {
        const away = Math.abs(left + width / 2 - seat.middle);
        consider(left, seat.top - 6 - size.height, size, "bottom", base + 4 + away * 0.1);
        consider(left, bottom + (compact ? UNDER_SEAT + 1 : 15), size, "top", base + 12 + away * 0.1);
      }
    }
  }
  return best ?? { left: -60, top: -30, width: 126, height: 24, lines: 1, tail: "bottom" };
}

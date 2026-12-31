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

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
}

/** Card widths in px (height is 1.4x). */
export const CARD_WIDTHS = {
  compact: { xs: 28, md: 46, hero: 62 },
  regular: { xs: 36, md: 72, hero: 84 },
} as const;

const REGULAR = { width: 800, height: 500, maxWidth: 1024, maxHeight: 680 };
const MAX_UPSCALE = 1.35;

/** Portrait keeps 14px free under the viewer's seat. Seat centres in px on the smallest size where nothing overlaps. */
interface Preset {
  width: number;
  height: number;
  maxWidth: number;
  maxHeight: number;
  board: number;
  hero: number;
  top: number;
  /** Side rows, from the top down. */
  rows: number[];
  sideX: number;
}

const PORTRAIT_SMALL: Preset = {
  width: 378, height: 534, maxWidth: 430, maxHeight: 820,
  board: 216, hero: 440, top: 50, rows: [120, 330], sideX: 57,
};
const PORTRAIT_FULL: Preset = {
  width: 378, height: 574, maxWidth: 430, maxHeight: 820,
  board: 240, hero: 480, top: 50, rows: [150, 335, 430], sideX: 57,
};
const LANDSCAPE: Preset = {
  width: 480, height: 392, maxWidth: 720, maxHeight: 460,
  board: 186, hero: 346, top: 50, rows: [172, 320], sideX: 44,
};

/** X centres of the top row, in percent. */
const TOP_ROW: Record<number, number[]> = {
  0: [],
  1: [50],
  2: [37.5, 62.5],
  3: [17, 50, 83],
  4: [16.5, 39, 61, 83.5],
  5: [9.2, 29.6, 50, 70.4, 90.8],
};

/** How many side rows are used; the remaining opponents sit along the top. */
function sideRowCount(mode: "portrait" | "landscape", maxSeats: number): number {
  if (maxSeats <= 2) return 0;
  if (maxSeats <= 5) return 1;
  if (mode === "portrait" && maxSeats >= 8) return 3;
  return 2;
}

function presetSeats(p: Preset, mode: "portrait" | "landscape", maxSeats: number): SeatAnchor[] {
  const rows = p.rows.slice(0, sideRowCount(mode, maxSeats));
  const sideLeft = (p.sideX / p.width) * 100;
  const y = (px: number) => (px / p.height) * 100;
  const top = TOP_ROW[Math.max(0, maxSeats - 1 - rows.length * 2)] ?? TOP_ROW[5];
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
    };
  }

  const mode = availableWidth < availableHeight * 0.95 ? "portrait" : "landscape";
  const preset =
    mode === "landscape" ? LANDSCAPE : maxSeats >= 8 ? PORTRAIT_FULL : PORTRAIT_SMALL;
  const scale = Math.max(
    0.3,
    Math.min(MAX_UPSCALE, availableWidth / preset.width, availableHeight / preset.height)
  );
  return {
    mode,
    compact: true,
    width: Math.max(preset.width, Math.min(preset.maxWidth, availableWidth / scale)),
    height: Math.max(preset.height, Math.min(preset.maxHeight, availableHeight / scale)),
    scale,
    center: { left: 50, top: (preset.board / preset.height) * 100 },
    seats: presetSeats(preset, mode, maxSeats),
  };
}

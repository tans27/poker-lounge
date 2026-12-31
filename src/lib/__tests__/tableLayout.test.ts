import { describe, expect, it } from "vitest";
import { CARD_WIDTHS, companionPlace, computeTableLayout } from "../tableLayout.ts";

// Space left for the table: small phone, phone, phone sideways, tablet with side panel
const SPACES: Array<[string, number, number]> = [
  ["320x568", 308, 385],
  ["iPhone X in Safari", 363, 455],
  ["iPhone X full screen", 363, 626],
  ["390x844", 378, 660],
  ["667x375 sideways", 420, 315],
  ["844x390 sideways", 580, 330],
  ["1024x768 with panel", 640, 560],
];

interface Box { l: number; r: number; t: number; b: number }
const box = (x: number, y: number, w: number, h: number): Box => ({
  l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2,
});
const overlap = (a: Box, b: Box) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

describe("computeTableLayout", () => {
  for (const [name, w, h] of SPACES) {
    it(`keeps seats, board and edges apart: ${name}`, () => {
      for (let n = 2; n <= 10; n++) {
        const layout = computeTableLayout(w, h, n);
        expect(layout.compact).toBe(true);
        expect(layout.seats).toHaveLength(n);
        expect(layout.width * layout.scale).toBeLessThanOrEqual(w + 0.01);
        expect(layout.height * layout.scale).toBeLessThanOrEqual(h + 0.01);

        const md = CARD_WIDTHS.compact.md;
        const boxes = layout.seats.map((s, i) => {
          // Winnings and odds hang 16px below the name box
          const { width, panel, peek } = i === 0 ? layout.heroSeat : layout.seat;
          const [bw, bh] = [width, panel + peek + 16];
          const y = (s.top / 100) * layout.height + 8;
          return box((s.left / 100) * layout.width, y, bw, bh);
        });
        boxes.push(
          box(layout.width / 2, (layout.center.top / 100) * layout.height, md * 5 + 16, md * 1.4)
        );
        boxes.forEach((a, i) => {
          expect(a.l >= 0 && a.t >= 0 && a.r <= layout.width && a.b <= layout.height).toBe(true);
          boxes.slice(i + 1).forEach((b, j) => {
            expect(overlap(a, b), `${n} seats: ${i} and ${i + 1 + j}`).toBe(false);
          });
        });
      }
    });
  }

  for (const [name, w, h] of SPACES) {
    it(`keeps companions off other players, bets and the board: ${name}`, () => {
      for (let n = 2; n <= 10; n++) {
        const layout = computeTableLayout(w, h, n);
        const md = CARD_WIDTHS.compact.md;
        const at = (i: number) => ({
          x: (layout.seats[i].left / 100) * layout.width,
          y: (layout.seats[i].top / 100) * layout.height,
        });
        const board = box(layout.width / 2, (layout.center.top / 100) * layout.height, md * 5 + 16, md * 1.4);
        layout.seats.forEach((pos, i) => {
          const c = companionPlace(pos, i === 0, layout);
          const companion = box(at(i).x + c.x, at(i).y + c.y, c.width, c.height);
          expect(overlap(companion, board), `${n} seats: ${i} and the board`).toBe(false);
          expect(companion.t, `${n} seats: ${i} inside the table`).toBeGreaterThanOrEqual(0);
          layout.seats.forEach((_, j) => {
            if (j === i) return;
            // A bet hangs up to 19px below the name box
            const { width, panel, peek } = j === 0 ? layout.heroSeat : layout.seat;
            const other = box(at(j).x, at(j).y + 9.5, width, panel + peek + 19);
            expect(overlap(companion, other), `${n} seats: ${i} and ${j}`).toBe(false);
          });
        });
      }
    });
  }

  it("fills the width of an iPhone X with ten players", () => {
    const layout = computeTableLayout(363, 455, 10);
    expect(layout.width * layout.scale).toBeGreaterThan(355);
    // One across from the viewer and four down each side
    expect(layout.seats.filter((s) => s.left < 20)).toHaveLength(4);
    expect(layout.seats.filter((s) => s.left > 80)).toHaveLength(4);
  });

  it("keeps the full-size table when there is room", () => {
    expect(computeTableLayout(980, 560, 9)).toMatchObject({ mode: "regular", scale: 1 });
  });
});

import { describe, expect, it } from "vitest";
import { CARD_WIDTHS, computeTableLayout } from "../tableLayout.ts";

// Space left for the table: small phone, phone, phone sideways, tablet with side panel
const SPACES: Array<[string, number, number]> = [
  ["320x568", 308, 390],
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
          const hero: [number, number] = layout.mode === "landscape" ? [268, 88] : [132, 160];
          const [bw, bh] = i === 0 ? hero : [84, 88];
          return box((s.left / 100) * layout.width, (s.top / 100) * layout.height, bw, bh);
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

  it("keeps the full-size table when there is room", () => {
    expect(computeTableLayout(980, 560, 9)).toMatchObject({ mode: "regular", scale: 1 });
  });
});

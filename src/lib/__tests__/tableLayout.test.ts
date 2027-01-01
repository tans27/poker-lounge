import { describe, expect, it } from "vitest";
import { CARD_WIDTHS, chatPlace, companionPlace, computeTableLayout } from "../tableLayout.ts";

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

  for (const [name, w, h] of SPACES) {
    it(`keeps chat bubbles off actions, cards, stacks and bets: ${name}`, () => {
      for (let n = 2; n <= 10; n++) {
        const layout = computeTableLayout(w, h, n);
        const seats = layout.seats.map((pos, i) => {
          const { width, panel, peek } = i === 0 ? layout.heroSeat : layout.seat;
          const l = (pos.left / 100) * layout.width - width / 2;
          const t = (pos.top / 100) * layout.height - (panel + peek) / 2;
          // With the bet below the name box
          return { l, t, r: l + width, b: t + panel + peek + 19 };
        });
        const md = CARD_WIDTHS.compact.md;
        const board = box(layout.width / 2, (layout.center.top / 100) * layout.height, md * 5 + 16, md * 1.4);
        for (const text of ["ok", "Hay quá bạn ơi", "Ván này tôi tất tay luôn nhé, ai dám theo thì vào đây"]) {
          for (let i = 1; i < n; i++) {
            const p = chatPlace(layout, i, text);
            const l = (layout.seats[i].left / 100) * layout.width + p.left;
            const t = seats[i].t + p.top;
            const bubble = { l, t, r: l + p.width, b: t + p.height };
            const what = `${n} seats, ${i}, "${text}"`;
            expect(l >= 0 && t >= 0 && bubble.r <= layout.width && bubble.b <= layout.height, what).toBe(true);
            seats.forEach((s, j) => expect(overlap(bubble, s), `${what} on seat ${j}`).toBe(false));
            expect(overlap(bubble, board), `${what} on the board`).toBe(false);
          }
        }
      }
    });
  }

  it("keeps chat bubbles on wide tables against the seat, off cards, names and the board", () => {
    for (const [w, h] of [[800, 500], [896, 590], [1024, 680]]) {
      for (let n = 2; n <= 10; n++) {
        const layout = computeTableLayout(w, h, n);
        expect(layout.compact).toBe(false);
        const at = (i: number) => ({
          x: (layout.seats[i].left / 100) * layout.width,
          y: (layout.seats[i].top / 100) * layout.height,
        });
        for (const text of ["ok", "Hay quá bạn ơi", "Ván này tôi tất tay luôn nhé, ai dám theo thì vào đây"]) {
          for (let i = 1; i < n; i++) {
            const p = chatPlace(layout, i, text);
            const top = at(i).y - 56.5;
            const l = at(i).x + p.left;
            const bubble = { l, t: top + p.top, r: l + p.width, b: top + p.top + p.height };
            const what = `${w}x${h}, ${n} seats, ${i}, "${text}"`;
            for (let j = 1; j < n; j++) {
              const { x, y } = at(j);
              expect(overlap(bubble, box(x, y - 30.5, 72, 52)), `${what}: cards of ${j}`).toBe(false);
              expect(overlap(bubble, box(x, y + 26, 132, 61)), `${what}: name of ${j}`).toBe(false);
            }
            expect(overlap(bubble, box(at(0).x, at(0).y, 172, 202)), `${what}: own cards`).toBe(false);
            const board = box(w / 2, layout.height * 0.43, 392, 101);
            expect(overlap(bubble, board), `${what}: board`).toBe(false);
            // Touching distance
            const seat = box(at(i).x, at(i).y, 132 + 32, 113 + 32);
            expect(overlap(bubble, seat), `${what}: close`).toBe(true);
          }
        }
      }
    }
  });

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

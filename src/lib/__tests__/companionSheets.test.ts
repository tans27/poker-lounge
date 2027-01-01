import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { COMPANIONS } from "../../../shared/companion.ts";

const files = readdirSync("src/assets/companions").filter((f) => f.endsWith(".png"));

it("has a sheet for every character, and no sheet without one", () => {
  const ids: string[] = COMPANIONS.map((c) => c.id);
  expect(files).toEqual(expect.arrayContaining(ids.map((id) => `${id}.png`)));
  expect(files.filter((f) => !ids.includes(f.replace(/(-x[23])?\.png$/, "")))).toEqual([]);
});

it.each(files)("%s is a transparent sheet of the right shape", (file) => {
  const png = readFileSync(`src/assets/companions/${file}`);
  expect(png.toString("latin1", 1, 4)).toBe("PNG");
  const [width, height, colorType] = [png.readUInt32BE(16), png.readUInt32BE(20), png[25]];
  // 3 x 2 cells of 320 x 376, or a multiple of that
  expect(width / height).toBeCloseTo(960 / 752, 2);
  expect(width).toBeGreaterThanOrEqual(960);
  // With an alpha channel, or a palette that can have one
  expect([3, 4, 6]).toContain(colorType);
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VI } from "../i18n.vi.ts";
import { pickLang, translate, translateServerText } from "../i18n.ts";

const vi = (text: string) => translateServerText("vi", text);
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

describe("translations", () => {
  it("keeps the same placeholders in both languages", () => {
    for (const [en, text] of Object.entries(VI)) {
      expect(placeholders(text), en).toEqual(placeholders(en));
    }
  });

  it("fills in values", () => {
    expect(translate("en", "Waiting for {name}", { name: "An" })).toBe("Waiting for An");
    expect(translate("vi", "Waiting for {name}", { name: "An" })).toBe("Đang chờ An");
  });

  it("uses the saved choice, then the device language", () => {
    expect(pickLang("en", ["vi-VN"])).toBe("en");
    expect(pickLang(null, ["vi-VN", "en"])).toBe("vi");
    expect(pickLang(null, ["fr"])).toBe("en");
  });

  it("covers every error and log line the server can send", () => {
    const missing: string[] = [];
    for (const file of ["shared/engine.ts", "worker/PokerTableDO.ts", "worker/index.ts"]) {
      const source = readFileSync(file, "utf8");
      const found = [
        ...source.matchAll(/(?:new Error\(|error:|reason:|message:)\s*(["`])((?:(?!\1).)+)\1/g),
        ...source.matchAll(/appendLog\(\s*state,\s*(["`])((?:(?!\1).)+)\1/g),
      ];
      expect(found.length).toBeGreaterThan(5);
      for (const [, , raw] of found) {
        const sample = raw.replace(/\$\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, "7");
        // Built from a reason: covered by the test below
        if (raw.includes("${reason}")) continue;
        // Card names only: the same in both languages
        if (/^(Flop|Turn|River|Rabbit hunt): /.test(sample)) continue;
        if (vi(sample) === sample) missing.push(`${file}: ${raw}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("translates log lines and results, but keeps the hand names", () => {
    expect(vi("Full House, As full of 10s")).toBe("Full House, As full of 10s");
    expect(vi("Pair of Ks")).toBe("Pair of Ks");
    expect(vi("An Le raised to 600 (All-In)")).toBe("An Le raise lên 600 (All-In)");
    expect(vi("An folded (stood up)")).toBe("An fold (rời ghế)");
    expect(vi("An was removed by host with 40 chips")).toBe("An bị chủ bàn đuổi với 40 chip");
    expect(vi("An won 90 with Two Pair, As & 8s")).toBe("An thắng 90 với Two Pair, As & 8s");
    expect(vi("An won 90 (Flush, 9 high); Bo won 20")).toBe("An thắng 90 (Flush, 9 high); Bo thắng 20");
    expect(translateServerText("en", "Pair of Ks")).toBe("Pair of Ks");
  });
});

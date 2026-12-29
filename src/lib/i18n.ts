import { HAND_NAME, SERVER_PATTERNS, VI } from "./i18n.vi.ts";

export type Lang = "en" | "vi";

/** English source text. A key without a Vietnamese translation does not compile. */
export type TextKey = keyof typeof VI;
export type TextParams = Record<string, string | number>;

export function translate(lang: Lang, key: TextKey, params: TextParams = {}): string {
  const text: string = lang === "vi" ? VI[key] : key;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole
  );
}

/** Text made by the server or the game engine (always English): errors, log lines, hand names. */
export function translateServerText(lang: Lang, text: string): string {
  if (lang === "en") return text;
  if (Object.hasOwn(VI, text)) return VI[text as TextKey];
  for (const [pattern, build] of [...HAND_NAME, ...SERVER_PATTERNS]) {
    const match = pattern.exec(text);
    if (match) return build(match, (inner) => translateServerText(lang, inner));
  }
  return text;
}

/** Saved choice first, then the language of the device. */
export function pickLang(stored: string | null, deviceLanguages: readonly string[]): Lang {
  if (stored === "en" || stored === "vi") return stored;
  return deviceLanguages[0]?.toLowerCase().startsWith("vi") ? "vi" : "en";
}

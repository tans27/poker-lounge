import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  pickLang,
  translate,
  translateServerText,
  type Lang,
  type TextKey,
  type TextParams,
} from "../lib/i18n.ts";

const LANG_STORAGE_KEY = "poker_lounge_lang";

interface LanguageContextValue {
  lang: Lang;
  toggleLang: () => void;
  /** App text. */
  t: (key: TextKey, params?: TextParams) => string;
  /** Text that came from the server or the game engine. */
  ts: (text: string) => string;
}

function makeValue(lang: Lang, toggleLang: () => void): LanguageContextValue {
  return {
    lang,
    toggleLang,
    t: (key, params) => translate(lang, key, params),
    ts: (text) => translateServerText(lang, text),
  };
}

// English without a provider, so components can be rendered on their own in tests
const LanguageContext = createContext<LanguageContextValue>(makeValue("en", () => {}));

function readInitialLang(): Lang {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(LANG_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return pickLang(stored, navigator.languages ?? [navigator.language]);
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(readInitialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const toggleLang = useCallback(() => {
    const next: Lang = lang === "en" ? "vi" : "en";
    setLang(next);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, [lang]);

  const value = useMemo(() => makeValue(lang, toggleLang), [lang, toggleLang]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLang(): LanguageContextValue {
  return useContext(LanguageContext);
}

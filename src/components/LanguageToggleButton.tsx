import { Languages } from "lucide-react";
import { useLang } from "../contexts/LanguageContext.tsx";

/** Shows the current language; tapping switches to the other one. */
export function LanguageToggleButton() {
  const { lang, toggleLang } = useLang();
  const label = lang === "en" ? "Chuyển sang tiếng Việt" : "Switch to English";
  return (
    <button
      type="button"
      onClick={toggleLang}
      title={label}
      aria-label={label}
      className="shrink-0 flex items-center justify-center gap-1 px-2 py-1.5 rounded-full bg-well hover:bg-well-2 text-xs font-semibold text-ink transition cursor-pointer"
    >
      <Languages className="w-3.5 h-3.5 text-good" />
      {lang.toUpperCase()}
    </button>
  );
}

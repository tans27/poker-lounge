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
      className="shrink-0 flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition cursor-pointer"
    >
      <Languages className="w-3.5 h-3.5 text-emerald-400" />
      {lang.toUpperCase()}
    </button>
  );
}

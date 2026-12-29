import { Moon, Sun } from "lucide-react";
import { useTheme } from "../contexts/ThemeContext.tsx";
import { useLang } from "../contexts/LanguageContext.tsx";

interface ThemeToggleButtonProps {
  compact?: boolean;
  className?: string;
}

export function ThemeToggleButton({
  compact = false,
  className = "",
}: ThemeToggleButtonProps) {
  const { theme, toggleTheme } = useTheme();
  const { t } = useLang();
  const isLight = theme === "light";

  if (compact) {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        title={isLight ? t("Dark Mode") : t("Light Mode")}
        className={`shrink-0 min-h-[30px] flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-900 border border-slate-700/80 text-[11px] text-slate-300 active:scale-95 transition cursor-pointer ${className}`}
      >
        {isLight ? (
          <>
            <Moon className="w-3 h-3 text-indigo-400" />
            <span>{t("Dark")}</span>
          </>
        ) : (
          <>
            <Sun className="w-3 h-3 text-amber-400" />
            <span>{t("Light")}</span>
          </>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={isLight ? t("Dark Mode") : t("Light Mode")}
      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition cursor-pointer ${className}`}
    >
      {isLight ? (
        <Moon className="w-3.5 h-3.5 text-indigo-400" />
      ) : (
        <Sun className="w-3.5 h-3.5 text-amber-400" />
      )}
      <span className="hidden sm:inline">{isLight ? t("Dark") : t("Light")}</span>
    </button>
  );
}

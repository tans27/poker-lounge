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
        className={`shrink-0 min-h-[30px] flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-well border border-line text-[11px] text-ink-2 active:scale-95 transition cursor-pointer ${className}`}
      >
        {isLight ? (
          <>
            <Moon className="w-3 h-3 text-link" />
            <span>{t("Dark")}</span>
          </>
        ) : (
          <>
            <Sun className="w-3 h-3 text-warn" />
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
      className={`flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-full bg-well hover:bg-well-2 text-xs font-medium text-ink transition cursor-pointer ${className}`}
    >
      {isLight ? (
        <Moon className="w-3.5 h-3.5 text-link" />
      ) : (
        <Sun className="w-3.5 h-3.5 text-warn" />
      )}
      <span className="hidden sm:inline">{isLight ? t("Dark") : t("Light")}</span>
    </button>
  );
}

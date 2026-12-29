import type { ReactNode } from "react";
import { Coins, Languages, Layers, Moon, Settings, Sun, Volume2, VolumeX } from "lucide-react";
import { useTheme } from "../contexts/ThemeContext.tsx";
import { useConfirmTap } from "../lib/useConfirmTap.ts";
import { usePopover } from "../lib/usePopover.ts";
import { useLang } from "../contexts/LanguageContext.tsx";

const ICON = "w-4 h-4";

export function MenuItem({
  icon,
  label,
  onClick,
  badge = 0,
  pressed,
  danger = false,
  confirm = false,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  badge?: number;
  /** Set for on/off settings. */
  pressed?: boolean;
  danger?: boolean;
  /** Ask for a second tap first. */
  confirm?: boolean;
}) {
  const { t } = useLang();
  const { asking, press } = useConfirmTap(onClick);
  return (
    <button
      type="button"
      onClick={confirm ? press : onClick}
      aria-pressed={pressed}
      className={`w-full min-h-[44px] flex items-center gap-2 px-2.5 rounded-lg border text-left text-xs font-semibold cursor-pointer active:scale-[0.98] transition ${
        asking
          ? "bg-rose-600 border-rose-500 text-white"
          : pressed
          ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
          : danger
            ? "bg-slate-800 border-slate-700 text-rose-300"
            : "bg-slate-800 border-slate-700 text-slate-200"
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="flex-1 min-w-0">{asking ? t("Sure?") : label}</span>
      {badge > 0 && (
        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold flex items-center justify-center">
          {badge}
        </span>
      )}
    </button>
  );
}

export interface DisplaySettingsProps {
  showBB: boolean;
  fourColorDeck: boolean;
  muted: boolean;
  onToggleBB: () => void;
  onToggleFourColor: () => void;
  onToggleMute: () => void;
}

/** Personal display options, shared by the desktop menu and the mobile bubble. */
export function DisplaySettings(props: DisplaySettingsProps) {
  const { theme, toggleTheme } = useTheme();
  const { t, lang, toggleLang } = useLang();
  return (
    <>
      <MenuItem
        icon={<Coins className={ICON} />}
        label={t("Show in BB")}
        pressed={props.showBB}
        onClick={props.onToggleBB}
      />
      <MenuItem
        icon={<Layers className={ICON} />}
        label={t("4-Color")}
        pressed={props.fourColorDeck}
        onClick={props.onToggleFourColor}
      />
      <MenuItem
        icon={props.muted ? <VolumeX className={ICON} /> : <Volume2 className={ICON} />}
        label={t("Sound")}
        pressed={!props.muted}
        onClick={props.onToggleMute}
      />
      <MenuItem
        icon={theme === "light" ? <Moon className={ICON} /> : <Sun className={ICON} />}
        label={theme === "light" ? t("Dark Mode") : t("Light Mode")}
        onClick={toggleTheme}
      />
      <MenuItem
        icon={<Languages className={ICON} />}
        label={lang === "en" ? "Tiếng Việt" : "English"}
        onClick={toggleLang}
      />
    </>
  );
}

/** Desktop header button. */
export function SettingsMenu(props: DisplaySettingsProps) {
  const { t } = useLang();
  const { open, setOpen, rootRef } = usePopover<HTMLDivElement>();
  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t("Display settings")}
        title={t("Display settings")}
        className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
      >
        <Settings className="w-4 h-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 z-50 w-[300px] rounded-2xl border border-slate-700 bg-[#121821] p-2 shadow-2xl grid grid-cols-2 gap-1.5">
          <DisplaySettings {...props} />
        </div>
      )}
    </div>
  );
}

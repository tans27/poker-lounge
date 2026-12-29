import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  Coins,
  Copy,
  DoorOpen,
  Layers,
  Menu,
  MessageSquare,
  Moon,
  Pause,
  Play,
  PlusCircle,
  Receipt,
  ScrollText,
  Shield,
  Sun,
  UserMinus,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useTheme } from "../contexts/ThemeContext.tsx";
import type { DrawerTab } from "./TableDrawer.tsx";

interface BubbleMenuProps {
  unreadChat: number;
  hostPendingCount: number;
  isHost: boolean;
  isInactive: boolean;
  gameStarted: boolean;
  paused: boolean;
  seated: boolean;
  sittingOut: boolean;
  canRebuy: boolean;
  showBB: boolean;
  fourColorDeck: boolean;
  muted: boolean;
  copiedLink: boolean;
  onOpenTab: (tab: DrawerTab) => void;
  onRebuy: () => void;
  onToggleSitOut: () => void;
  onStandUp: () => void;
  onTogglePause: () => void;
  onToggleBB: () => void;
  onToggleFourColor: () => void;
  onToggleMute: () => void;
  onCopyInvite: () => void;
}

function MenuItem({
  icon,
  label,
  onClick,
  badge = 0,
  pressed,
  danger = false,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  badge?: number;
  /** Set for on/off settings. */
  pressed?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={`w-full min-h-[44px] flex items-center gap-2 px-2.5 rounded-lg border text-left text-xs font-semibold cursor-pointer active:scale-[0.98] transition ${
        pressed
          ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
          : danger
            ? "bg-slate-800 border-slate-700 text-rose-300"
            : "bg-slate-800 border-slate-700 text-slate-200"
      }`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="flex-1 min-w-0">{label}</span>
      {badge > 0 && (
        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold flex items-center justify-center">
          {badge}
        </span>
      )}
    </button>
  );
}

const ICON = "w-4 h-4";

/** Mobile / tablet menu: one floating button holding every table control. */
export function BubbleMenu(props: BubbleMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const { theme, toggleTheme } = useTheme();
  const attention = props.unreadChat + (props.isHost ? props.hostPendingCount : 0);
  const canPlay = !props.isInactive && props.seated;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  /** Actions close the menu; display settings leave it open. */
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div ref={rootRef} className="relative">
      {open && (
        <div
          id="table-bubble-menu"
          className="absolute right-0 bottom-full mb-2 z-50 w-[min(300px,calc(100vw-16px))] max-h-[65dvh] overflow-y-auto rounded-2xl border border-slate-700 bg-[#121821] p-2 shadow-2xl grid grid-cols-2 gap-1.5"
        >
          <MenuItem
            icon={<MessageSquare className={ICON} />}
            label="Chat"
            badge={props.unreadChat}
            onClick={run(() => props.onOpenTab("chat"))}
          />
          <MenuItem
            icon={<ScrollText className={ICON} />}
            label="Log"
            onClick={run(() => props.onOpenTab("log"))}
          />
          <MenuItem
            icon={<Receipt className={ICON} />}
            label="Ledger"
            onClick={run(() => props.onOpenTab("ledger"))}
          />
          {props.isHost && (
            <MenuItem
              icon={<Shield className={ICON} />}
              label="Host"
              badge={props.hostPendingCount}
              onClick={run(() => props.onOpenTab("host"))}
            />
          )}
          {!props.isInactive && props.isHost && props.gameStarted && (
            <MenuItem
              icon={props.paused ? <Play className={ICON} /> : <Pause className={ICON} />}
              label={props.paused ? "Resume" : "Pause"}
              onClick={run(props.onTogglePause)}
            />
          )}
          {props.canRebuy && (
            <MenuItem
              icon={<PlusCircle className={ICON} />}
              label="Rebuy"
              onClick={run(props.onRebuy)}
            />
          )}
          {canPlay && (
            <>
              <MenuItem
                icon={<DoorOpen className={ICON} />}
                label={props.sittingOut ? "I'm Back" : "Sit Out"}
                onClick={run(props.onToggleSitOut)}
              />
              <MenuItem
                icon={<UserMinus className={ICON} />}
                label="Stand Up"
                danger
                onClick={run(props.onStandUp)}
              />
            </>
          )}

          <div className="col-span-2 h-px my-0.5 bg-slate-700/70" />

          <MenuItem
            icon={<Coins className={ICON} />}
            label="Show in BB"
            pressed={props.showBB}
            onClick={props.onToggleBB}
          />
          <MenuItem
            icon={<Layers className={ICON} />}
            label="4-Color"
            pressed={props.fourColorDeck}
            onClick={props.onToggleFourColor}
          />
          <MenuItem
            icon={props.muted ? <VolumeX className={ICON} /> : <Volume2 className={ICON} />}
            label="Sound"
            pressed={!props.muted}
            onClick={props.onToggleMute}
          />
          <MenuItem
            icon={theme === "light" ? <Moon className={ICON} /> : <Sun className={ICON} />}
            label={theme === "light" ? "Dark Mode" : "Light Mode"}
            onClick={toggleTheme}
          />
          <div className="col-span-2">
            <MenuItem
              icon={props.copiedLink ? <Check className={ICON} /> : <Copy className={ICON} />}
              label={props.copiedLink ? "Link copied" : "Copy invite link"}
              onClick={props.onCopyInvite}
            />
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="table-bubble-menu"
        aria-label={open ? "Close table menu" : "Open table menu"}
        className="relative w-[52px] h-[52px] rounded-full bg-slate-800 border border-slate-600 text-slate-100 shadow-xl flex items-center justify-center cursor-pointer active:scale-95 transition"
      >
        {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        {!open && attention > 0 && (
          <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold flex items-center justify-center">
            {attention > 9 ? "9+" : attention}
          </span>
        )}
      </button>
    </div>
  );
}

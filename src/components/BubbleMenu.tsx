import {
  Check,
  Copy,
  DoorOpen,
  History,
  Menu,
  MessageSquare,
  Pause,
  Play,
  PlusCircle,
  Receipt,
  Shield,
  Trophy,
  UserMinus,
  X,
} from "lucide-react";
import { usePopover } from "../lib/usePopover.ts";
import { DisplaySettings, MenuItem, type DisplaySettingsProps } from "./DisplaySettings.tsx";
import type { DrawerTab } from "./TableDrawer.tsx";
import { useLang } from "../contexts/LanguageContext.tsx";

interface BubbleMenuProps extends DisplaySettingsProps {
  unreadChat: number;
  hostPendingCount: number;
  isHost: boolean;
  isInactive: boolean;
  gameStarted: boolean;
  paused: boolean;
  seated: boolean;
  sittingOut: boolean;
  /** False when out of chips: only a rebuy brings the player back. */
  canToggleSitOut: boolean;
  canRebuy: boolean;
  copiedLink: boolean;
  onOpenTab: (tab: DrawerTab) => void;
  onOpenSummary: () => void;
  onRebuy: () => void;
  onToggleSitOut: () => void;
  onStandUp: () => void;
  onTogglePause: () => void;
  onCopyInvite: () => void;
}

const ICON = "w-4 h-4";

/** Mobile / tablet menu: one floating button holding every table control. */
export function BubbleMenu(props: BubbleMenuProps) {
  const { t } = useLang();
  const { open, setOpen, rootRef } = usePopover<HTMLDivElement>();
  const attention = props.unreadChat + (props.isHost ? props.hostPendingCount : 0);
  const canPlay = !props.isInactive && props.seated;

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
          className="absolute right-0 bottom-full mb-2 z-50 w-[min(300px,calc(100vw-16px))] max-h-[calc(100dvh-130px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto rounded-2xl paper p-2 grid grid-cols-2 gap-1.5 short:w-[min(600px,calc(100vw-16px))] short:grid-cols-4"
        >
          <MenuItem
            icon={<MessageSquare className={ICON} />}
            label={t("Chat")}
            badge={props.unreadChat}
            onClick={run(() => props.onOpenTab("chat"))}
          />
          <MenuItem
            icon={<History className={ICON} />}
            label={t("Replay")}
            onClick={run(() => props.onOpenTab("log"))}
          />
          <MenuItem
            icon={<Receipt className={ICON} />}
            label={t("Ledger")}
            onClick={run(() => props.onOpenTab("ledger"))}
          />
          <MenuItem
            icon={<Trophy className={ICON} />}
            label={t("Night summary")}
            onClick={run(props.onOpenSummary)}
          />
          {props.isHost && (
            <MenuItem
              icon={<Shield className={ICON} />}
              label={t("Host")}
              badge={props.hostPendingCount}
              onClick={run(() => props.onOpenTab("host"))}
            />
          )}
          {!props.isInactive && props.isHost && props.gameStarted && (
            <MenuItem
              icon={props.paused ? <Play className={ICON} /> : <Pause className={ICON} />}
              label={props.paused ? t("Resume") : t("Pause")}
              onClick={run(props.onTogglePause)}
            />
          )}
          {props.canRebuy && (
            <MenuItem
              icon={<PlusCircle className={ICON} />}
              label={t("Rebuy")}
              onClick={run(props.onRebuy)}
            />
          )}
          {canPlay && (
            <>
              {props.canToggleSitOut && (
                <MenuItem
                  icon={<DoorOpen className={ICON} />}
                  label={props.sittingOut ? t("I'm Back") : t("Sit Out")}
                  onClick={run(props.onToggleSitOut)}
                />
              )}
              <MenuItem
                icon={<UserMinus className={ICON} />}
                label={t("Stand Up")}
                danger
                confirm
                onClick={run(props.onStandUp)}
              />
            </>
          )}

          <div className="col-span-2 short:col-span-4 h-px my-0.5 bg-well-2" />

          <DisplaySettings {...props} />
          <div className="short:col-span-3">
            <MenuItem
              icon={props.copiedLink ? <Check className={ICON} /> : <Copy className={ICON} />}
              label={props.copiedLink ? t("Link copied") : t("Copy invite link")}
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
        aria-label={open ? t("Close table menu") : t("Open table menu")}
        className="relative w-[52px] h-[52px] rounded-full bg-well border border-line text-ink flex items-center justify-center cursor-pointer active:scale-95 transition"
      >
        {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        {!open && attention > 0 && (
          <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-chip text-chip-ink text-[10px] font-bold flex items-center justify-center">
            {attention > 9 ? "9+" : attention}
          </span>
        )}
      </button>
    </div>
  );
}

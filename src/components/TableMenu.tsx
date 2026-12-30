import type { ButtonHTMLAttributes, ReactNode } from "react";
import {
  Check,
  Copy,
  History,
  Home,
  Menu,
  PlusCircle,
  Receipt,
  Shield,
  Trophy,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { usePopover } from "../lib/usePopover.ts";
import { DisplaySettings, MenuItem, type DisplaySettingsProps } from "./DisplaySettings.tsx";
import type { DrawerTab } from "./TableDrawer.tsx";
import { useLang } from "../contexts/LanguageContext.tsx";

interface TableMenuProps extends DisplaySettingsProps {
  hostPendingCount: number;
  isHost: boolean;
  connected: boolean;
  canRebuy: boolean;
  copiedLink: boolean;
  onOpenTab: (tab: DrawerTab) => void;
  onOpenSummary: () => void;
  onRebuy: () => void;
  onCopyInvite: () => void;
}

const ICON = "w-4 h-4";

/** Phone / tablet menu, in the top left corner: everything that has no button of its own. */
export function TableMenu(props: TableMenuProps) {
  const { t } = useLang();
  const { open, setOpen, rootRef } = usePopover<HTMLDivElement>();
  const navigate = useNavigate();

  /** Actions close the menu; display settings leave it open. */
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <div ref={rootRef} className="relative">
      {open && (
        <div
          id="table-menu"
          className="absolute left-0 top-full mt-1 z-50 w-[min(300px,calc(100vw-16px))] max-h-[calc(100dvh-130px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto rounded-2xl paper p-2 grid grid-cols-2 gap-1.5 short:w-[min(600px,calc(100vw-16px))] short:grid-cols-4"
        >
          <MenuItem
            icon={<Home className={ICON} />}
            label={t("Back to Lobby")}
            onClick={run(() => navigate("/"))}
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
          {props.canRebuy && (
            <MenuItem
              icon={<PlusCircle className={ICON} />}
              label={t("Rebuy")}
              onClick={run(props.onRebuy)}
            />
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

      <TopButton
        icon={open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        label={t("Menu")}
        title={props.connected ? undefined : t("Reconnecting")}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="table-menu"
      >
        <span
          className={`absolute top-0.5 right-1.5 w-2 h-2 rounded-full ${
            props.connected ? "bg-good" : "bg-danger animate-pulse"
          }`}
        />
      </TopButton>
    </div>
  );
}

/** An icon with its name below it. */
export function TopButton({
  icon,
  label,
  children,
  ...rest
}: { icon: ReactNode; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className="relative h-11 min-w-11 px-1 flex flex-col items-center justify-center gap-0.5 rounded-lg text-ink cursor-pointer active:scale-95 transition"
      {...rest}
    >
      {icon}
      <span className="text-[10px] leading-3 font-semibold whitespace-nowrap">{label}</span>
      {children}
    </button>
  );
}

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Minus, Plus } from "lucide-react";
import type {
  ActionType,
  Card,
  LegalActions,
  PublicTableState,
  ShowOption,
} from "../../shared/types.ts";
import { formatCard } from "../../shared/cards.ts";
import { useSecondsLeft } from "../lib/useSecondsLeft.ts";
import { getBetPresets } from "../lib/betSizes.ts";
import { formatChips } from "../lib/format.ts";
import {
  getAmountToCall,
  isPreActionValid,
  resolvePreAction,
  type PreAction,
} from "../lib/preAction.ts";
import { useLang } from "../contexts/LanguageContext.tsx";

interface ActionBarProps {
  table: PublicTableState;
  currentUserId: string;
  showBB: boolean;
  preAction: PreAction | null;
  onChangePreAction: (next: PreAction | null) => void;
  onAction: (action: ActionType, amount?: number) => void;
  onSetShowOption: (option: ShowOption) => void;
  /** Viewer's local copy of hole cards (kept after folding). */
  myHoleCards?: Card[] | null;
  onShowCards?: (cardIndexes: number[]) => void;
  onSitBackIn?: () => void;
  /** Set only when the viewer may rebuy now. */
  onRebuy?: () => void;
}

const BUTTON =
  "flex-1 min-w-0 h-14 short:w-full short:h-auto short:min-h-10 short:max-h-14 px-2 rounded-full text-sm sm:text-base font-bold leading-tight cursor-pointer active:scale-[0.98] transition-transform";
const TONES = {
  fold: "bg-well hover:bg-well-2 text-bad",
  call: "bg-key hover:bg-key-2 text-on-key",
  raise: "bg-chip hover:bg-chip-2 text-chip-ink",
  neutral: "bg-well hover:bg-well-2 text-ink",
  selected: "bg-key hover:bg-key-2 text-on-key",
} as const;

function BarButton({
  tone,
  onClick,
  children,
  pressed,
}: {
  tone: keyof typeof TONES;
  onClick: () => void;
  children: ReactNode;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={`${BUTTON} ${TONES[tone]}`}
    >
      {children}
    </button>
  );
}

/** Time left to act; turns red for the last seconds. */
function TurnSeconds({ deadline }: { deadline: number | null }) {
  const seconds = useSecondsLeft(deadline);
  if (seconds === null) return null;
  return (
    <span
      className={`font-mono font-bold tabular-nums ${
        seconds <= 5 ? "text-bad" : "text-ink"
      }`}
    >
      {seconds}s
    </span>
  );
}

/**
 * Same two rows in every state, so the table above never changes size.
 * On a phone held sideways it is a column beside the table instead.
 */
function Bar({
  info,
  active = false,
  wide = false,
  children,
}: {
  info: ReactNode;
  active?: boolean;
  /** Also use the menu bubble's column. */
  wide?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      className={`short:h-full rounded-[24px] border p-2 flex flex-col gap-2 ${
        wide
          ? "h-[168px] sm:h-[120px] -mr-[60px] lg:mx-auto lg:w-full lg:max-w-2xl short:mr-0"
          : "h-[120px] w-full max-w-2xl mx-auto"
      } ${
        active
          ? "paper border-transparent turn-glow"
          : children
            ? "bg-seat border-transparent"
            : "border-transparent"
      }`}
    >
      <div className="flex-1 min-h-0 short:min-h-fit flex short:flex-wrap items-center justify-center gap-2 short:gap-y-0 text-[13px] sm:text-sm text-ink-2 text-center">
        {info}
      </div>
      {children && (
        <div className="flex gap-2 short:flex-[4] short:min-h-0 short:flex-col short:justify-end">
          {children}
        </div>
      )}
    </div>
  );
}

function RaiseControls({
  legal,
  table,
  showBB,
  onCancel,
  onSubmit,
}: {
  legal: LegalActions;
  table: PublicTableState;
  showBB: boolean;
  onCancel: () => void;
  onSubmit: (amount: number) => void;
}) {
  const { t } = useLang();
  const { minBetOrRaiseTo: min, maxBetOrRaiseTo: max } = legal;
  const bb = table.config.bigBlind;
  const step = Math.max(1, table.config.smallBlind);
  const [text, setText] = useState(String(min));
  const inputRef = useRef<HTMLInputElement>(null);
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.floor(n) || min));
  const amount = clamp(Number(text));

  useEffect(() => {
    // Phones would open the keyboard over the table
    if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.select();
  }, []);

  const presets = getBetPresets(table, legal);
  const nudge = (by: number) => setText(String(clamp(amount + by)));
  const nudgeClass = `shrink-0 w-11 h-10 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-40 ${TONES.neutral}`;

  // Takes the menu bubble's place (TablePage hides it). On phones it is one row taller,
  // so the table above shrinks a little instead of being covered.
  return (
    <div data-bet-panel className="short:h-full">
      <Bar
        active
        wide
        info={
          <div className="w-full grid grid-cols-5 short:grid-cols-3 gap-1.5">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={!p.available}
                onClick={() => setText(String(p.value))}
                className={`h-10 rounded-full text-xs sm:text-sm font-semibold leading-4 whitespace-nowrap cursor-pointer disabled:opacity-35 disabled:cursor-default ${
                  p.available && amount === p.value ? TONES.selected : TONES.neutral
                }`}
              >
                {p.id === "min" ? t("Min") : p.label}
                {p.id === "all_in" && (
                  <span className="block font-mono text-[10px] leading-3">
                    {formatChips(max, bb, showBB)}
                  </span>
                )}
              </button>
            ))}
          </div>
        }
      >
        <div className="w-full flex flex-wrap sm:flex-nowrap short:flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            aria-label={t("Back")}
            className={`order-2 sm:order-1 short:order-2 shrink-0 w-11 h-14 short:h-11 rounded-full flex flex-col items-center justify-center text-xs leading-4 cursor-pointer ${TONES.neutral}`}
          >
            <ArrowLeft className="w-5 h-5" />
            <TurnSeconds deadline={table.turnDeadline} />
          </button>
          <div className="order-1 sm:order-2 short:order-1 basis-full sm:basis-0 short:basis-full grow min-w-0 flex items-center gap-2">
            <button
              type="button"
              onClick={() => nudge(-bb)}
              disabled={amount <= min}
              aria-label={t("Bet less")}
              className={nudgeClass}
            >
              <Minus className="w-4 h-4" />
            </button>
            <input
              type="range"
              aria-label={t("Bet size")}
              min={min}
              max={max}
              step={1}
              value={amount}
              onChange={(e) => {
                const raw = Number(e.target.value);
                // Snap to round amounts, but always allow the exact minimum and all-in
                const snapped = raw >= max || raw <= min ? raw : Math.round(raw / step) * step;
                setText(String(clamp(snapped)));
              }}
              className="poker-slider flex-1 min-w-0 cursor-pointer"
            />
            <button
              type="button"
              onClick={() => nudge(bb)}
              disabled={amount >= max}
              aria-label={t("Bet more")}
              className={nudgeClass}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <input
            ref={inputRef}
            type="number"
            inputMode="numeric"
            aria-label={t("Bet amount")}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => setText(String(amount))}
            onKeyDown={(e) => {
              if (e.key === "Enter") onSubmit(amount);
              if (e.key === "Escape") onCancel();
            }}
            className="order-3 flex-1 sm:flex-none short:flex-1 min-w-0 sm:w-24 h-14 short:h-11 rounded-xl bg-well border border-line text-center font-mono font-bold text-base text-ink focus:outline-none focus:border-ink"
          />
          <button
            type="button"
            onClick={() => onSubmit(amount)}
            className={`order-4 flex-[1.6] sm:flex-none short:flex-auto short:basis-full sm:w-40 h-14 short:h-12 px-1 rounded-full text-sm sm:text-base font-bold leading-tight cursor-pointer ${TONES.raise}`}
          >
            {amount >= max ? "All-In" : legal.canBet ? "Bet" : t("Raise to")}
            <span className="block font-mono">{formatChips(amount, bb, showBB)}</span>
          </button>
        </div>
      </Bar>
    </div>
  );
}

export function ActionBar({
  table,
  currentUserId,
  showBB,
  preAction,
  onChangePreAction,
  onAction,
  onSetShowOption,
  myHoleCards = null,
  onShowCards,
  onSitBackIn,
  onRebuy,
}: ActionBarProps) {
  const { t } = useLang();
  const viewerSeat = table.seats.find((s) => s?.userId === currentUserId);
  const legal = table.legalActions;
  const chips = (amount: number) => formatChips(amount, table.config.bigBlind, showBB);
  const canSize = legal !== null && (legal.canBet || legal.canRaise);
  // Facing an all-in decision only: no sizes to choose from
  const onlyAllIn = legal !== null && canSize && legal.minBetOrRaiseTo >= legal.maxBetOrRaiseTo;

  // Tied to one exact decision, so it closes by itself when the turn ends
  const turnKey = `${table.handNumber}-${table.street}-${table.currentBet}-${legal !== null}`;
  const [sizingFor, setSizingFor] = useState<string | null>(null);
  const sizing = canSize && sizingFor === turnKey;

  const submitSize = useCallback(
    (amount: number) => {
      if (!legal) return;
      setSizingFor(null);
      if (amount >= legal.maxBetOrRaiseTo) onAction("all_in");
      else onAction(legal.canBet ? "bet" : "raise", amount);
    },
    [legal, onAction]
  );

  const pressRaise = useCallback(() => {
    if (onlyAllIn) onAction("all_in");
    else setSizingFor(turnKey);
  }, [onlyAllIn, onAction, turnKey]);

  useEffect(() => {
    if (!preAction) return;
    if (!isPreActionValid(preAction, table, currentUserId)) {
      onChangePreAction(null);
      return;
    }
    if (!legal || table.paused) return;
    onChangePreAction(null);
    const action = resolvePreAction(preAction, legal);
    if (action) onAction(action);
  }, [preAction, table, currentUserId, legal, onAction, onChangePreAction]);

  // F = fold, C = check/call, R = choose a bet or raise
  useEffect(() => {
    if (!legal) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (document.querySelector("[aria-modal=true]")) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const key = e.key.toLowerCase();
      if (key === "f" && legal!.canFold) onAction("fold");
      else if (key === "c" && legal!.canCheck) onAction("check");
      else if (key === "c" && legal!.canCall) onAction("call");
      // Never all-in from a single key press
      else if (key === "r" && canSize && !onlyAllIn) pressRaise();
      else if (key === "escape") setSizingFor(null);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [legal, canSize, onlyAllIn, onAction, pressRaise]);

  if (!viewerSeat) {
    const request = table.pendingRequests.find(
      (r) => r.userId === currentUserId && r.type === "seat"
    );
    return (
      <Bar
        info={
          request
            ? t("Seat {seat} requested with {amount} chips. Waiting for the host to approve.", {
                seat: request.seatIndex + 1,
                amount: request.amount.toLocaleString(),
              })
            : t("You are watching. Tap an empty seat to join.")
        }
      />
    );
  }

  if (legal) {
    if (sizing) {
      return (
        <RaiseControls
          key={turnKey}
          legal={legal}
          table={table}
          showBB={showBB}
          onCancel={() => setSizingFor(null)}
          onSubmit={submitSize}
        />
      );
    }
    const callIsAllIn = legal.callAmount >= viewerSeat.stack;
    return (
      <Bar
        active
        info={
          <>
            <span className="font-display text-xl leading-none text-ink [@media(orientation:landscape)_and_(max-height:310px)]:text-base">{t("Your turn")}</span>
            <TurnSeconds deadline={table.turnDeadline} />
            {/* No room for a second line on very short screens; the Call button shows it too */}
            {legal.canCall && <span className="[@media(orientation:landscape)_and_(max-height:310px)]:hidden">{t("{amount} to call", { amount: chips(legal.callAmount) })}</span>}
            <span className="hidden pointer-fine:md:inline text-ink-3">
              {t("Keys: F fold, C check/call, R raise")}
            </span>
          </>
        }
      >
        {legal.canFold && (
          <BarButton tone="fold" onClick={() => onAction("fold")}>
            Fold
          </BarButton>
        )}
        {legal.canCheck && (
          <BarButton tone="call" onClick={() => onAction("check")}>
            Check
          </BarButton>
        )}
        {legal.canCall && (
          <BarButton tone="call" onClick={() => onAction("call")}>
            {callIsAllIn ? "Call All-In" : "Call"}
            <span className="block font-mono">{chips(legal.callAmount)}</span>
          </BarButton>
        )}
        {canSize && (
          <BarButton tone="raise" onClick={pressRaise}>
            {onlyAllIn ? (
              <>
                All-In
                <span className="block font-mono">{chips(legal.maxBetOrRaiseTo)}</span>
              </>
            ) : legal.canBet ? (
              "Bet"
            ) : (
              "Raise"
            )}
          </BarButton>
        )}
      </Bar>
    );
  }

  const handRunning = table.street !== "idle" && table.street !== "showdown";
  const handOver = table.street === "showdown" && table.winners.length > 0;

  // One tap back into the game, not hidden in the menu
  const inHand =
    handRunning && (viewerSeat.status === "active" || viewerSeat.status === "all_in");
  if (!inHand && viewerSeat.stack === 0) {
    if (table.pendingRequests.some((r) => r.userId === currentUserId && r.type === "rebuy")) {
      return <Bar info={t("Rebuy requested. Waiting for the host to approve.")} />;
    }
    if (onRebuy) {
      return (
        <Bar info={t("You are out of chips")}>
          <BarButton tone="raise" onClick={onRebuy}>
            {t("Rebuy")}
          </BarButton>
        </Bar>
      );
    }
  }
  if (!inHand && viewerSeat.stack > 0 && viewerSeat.sittingOut && onSitBackIn) {
    return (
      <Bar info={t("You are sitting out")}>
        <BarButton tone="raise" onClick={onSitBackIn}>
          {t("I'm Back")}
        </BarButton>
      </Bar>
    );
  }

  const wonByFold =
    handOver &&
    table.winners.length === 1 &&
    table.winners[0].userId === currentUserId &&
    viewerSeat.holeCardsCount === 2 &&
    !table.winners[0].handName;
  if (wonByFold) {
    const options: Array<{ id: ShowOption; label: string }> = [
      { id: "muck", label: t("Hide") },
      { id: "show_left", label: t("Left") },
      { id: "show_right", label: t("Right") },
      { id: "show_both", label: t("Both") },
    ];
    return (
      <Bar info={t("Everyone folded. Show your cards?")}>
        {options.map((opt) => (
          <BarButton
            key={opt.id}
            tone={viewerSeat.showOption === opt.id ? "selected" : "neutral"}
            pressed={viewerSeat.showOption === opt.id}
            onClick={() => onSetShowOption(opt.id)}
          >
            {opt.label}
          </BarButton>
        ))}
      </Bar>
    );
  }

  if (handOver && viewerSeat.status === "folded" && myHoleCards?.length === 2 && onShowCards) {
    const hidden = [0, 1].filter((i) => !viewerSeat.visibleCards?.[i]);
    if (hidden.length > 0) {
      return (
        <Bar info={t("You folded. Show your cards?")}>
          {hidden.map((i) => (
            <BarButton key={i} tone="neutral" onClick={() => onShowCards([i])}>
              {t("Show {card}", { card: formatCard(myHoleCards[i]) })}
            </BarButton>
          ))}
          {hidden.length === 2 && (
            <BarButton tone="neutral" onClick={() => onShowCards([0, 1])}>
              {t("Both")}
            </BarButton>
          )}
        </Bar>
      );
    }
  }

  const actingName =
    table.actingSeat !== null ? table.seats[table.actingSeat]?.displayName : undefined;
  const status = table.paused
    ? t("Game paused")
    : viewerSeat.sittingOut
      ? t("You are sitting out")
      : actingName
        ? t("Waiting for {name}", { name: actingName })
        : handRunning
          ? t("Hand in progress")
          : t("Waiting for the next hand");

  if (!handRunning || viewerSeat.status !== "active") return <Bar info={status} />;

  const toCall = getAmountToCall(table, currentUserId);
  const choose = (type: PreAction["type"]) =>
    onChangePreAction(
      preAction?.type === type
        ? null
        : { type, toCall, handNumber: table.handNumber, street: table.street }
    );
  return (
    <Bar info={t("{status}. Choose ahead:", { status })}>
      <BarButton
        tone={preAction?.type === "fold" ? "selected" : "neutral"}
        pressed={preAction?.type === "fold"}
        onClick={() => choose("fold")}
      >
        {toCall > 0 ? "Fold" : "Check / Fold"}
      </BarButton>
      <BarButton
        tone={preAction?.type === "call" ? "selected" : "neutral"}
        pressed={preAction?.type === "call"}
        onClick={() => choose("call")}
      >
        {toCall > 0 ? `Call ${chips(toCall)}` : "Check"}
      </BarButton>
    </Bar>
  );
}

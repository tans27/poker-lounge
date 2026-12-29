import { useEffect, useRef, useState } from "react";
import type {
  ActionType,
  Card,
  PublicTableState,
  ShowOption,
} from "../../shared/types.ts";
import { evaluateLiveHand } from "../../shared/evaluator.ts";
import { formatCard } from "../../shared/cards.ts";
import { formatChips, HAND_TIER_BADGE_CLASSES } from "../lib/format.ts";

export type PreAction = "none" | "auto_fold" | "check_fold" | "call_any";

interface ActionBarProps {
  table: PublicTableState;
  currentUserId: string;
  showBB: boolean;
  preAction: PreAction;
  onChangePreAction: (next: PreAction) => void;
  onAction: (action: ActionType, amount?: number) => void;
  onSetShowOption: (option: ShowOption) => void;
  /** Viewer's local copy of hole cards (kept after folding). */
  myHoleCards?: Card[] | null;
  onShowCards?: (cardIndexes: number[]) => void;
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
}: ActionBarProps) {
  const viewerSeat = table.seats.find((s) => s?.userId === currentUserId);
  const actingName =
    table.actingSeat !== null ? (table.seats[table.actingSeat]?.displayName ?? null) : null;
  const legal = table.legalActions;
  const bb = table.config.bigBlind;
  const liveHand =
    viewerSeat &&
    viewerSeat.status !== "folded" &&
    viewerSeat.visibleCards?.length === 2 &&
    viewerSeat.visibleCards[0] &&
    viewerSeat.visibleCards[1]
      ? evaluateLiveHand(
          [viewerSeat.visibleCards[0], viewerSeat.visibleCards[1]],
          table.board
        )
      : null;
  const [betAmount, setBetAmount] = useState<number>(legal?.minBetOrRaiseTo ?? bb);
  const betInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (legal) {
      setBetAmount(legal.minBetOrRaiseTo);
    }
  }, [legal?.minBetOrRaiseTo, legal?.maxBetOrRaiseTo, table.actingSeat, table.street]);

  // Execute pre-action automatically when it becomes viewer's turn
  useEffect(() => {
    if (!legal || preAction === "none") return;

    if (preAction === "auto_fold") {
      onChangePreAction("none");
      if (legal.canFold) onAction("fold");
      else if (legal.canCheck) onAction("check");
      return;
    }

    if (preAction === "check_fold") {
      onChangePreAction("none");
      if (legal.canCheck) onAction("check");
      else if (legal.canFold) onAction("fold");
      return;
    }

    if (preAction === "call_any") {
      onChangePreAction("none");
      if (legal.canCheck) onAction("check");
      else if (legal.canCall) onAction("call");
    }
  }, [legal, preAction, onAction, onChangePreAction]);

  // Keyboard shortcuts: F = Fold, C = Check/Call, R = Raise/Bet, Space = focus bet input
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!legal) return;

      const key = e.key.toLowerCase();
      if (key === "f" && legal.canFold) {
        e.preventDefault();
        onAction("fold");
      } else if (key === "c") {
        if (legal.canCheck) {
          e.preventDefault();
          onAction("check");
        } else if (legal.canCall) {
          e.preventDefault();
          onAction("call");
        }
      } else if (key === "r" && (legal.canBet || legal.canRaise)) {
        e.preventDefault();
        onAction(legal.canBet ? "bet" : "raise", betAmount);
      } else if (e.code === "Space" && (legal.canBet || legal.canRaise)) {
        e.preventDefault();
        betInputRef.current?.focus();
        betInputRef.current?.select();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [legal, betAmount, onAction]);

  // Uncontested winner Show / Muck bar
  const isUncontestedWinner =
    table.street === "showdown" &&
    table.winners.length === 1 &&
    table.winners[0].userId === currentUserId &&
    viewerSeat &&
    viewerSeat.holeCardsCount === 2 &&
    !table.winners[0].handName;

  if (isUncontestedWinner && viewerSeat) {
    const options: Array<{ id: ShowOption; label: string }> = [
      { id: "muck", label: "Muck" },
      { id: "show_left", label: "Show Left" },
      { id: "show_right", label: "Show Right" },
      { id: "show_both", label: "Show Both" },
    ];
    return (
      <div className="w-full max-w-3xl mx-auto rounded-2xl border border-amber-500/40 bg-[#121821]/95 px-3 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xl">
        <span className="text-xs font-medium text-amber-200">
          You won uncontested — Show or Muck your hand?
        </span>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
          {options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onSetShowOption(opt.id)}
              className={`min-h-[48px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl text-xs font-semibold transition active:scale-[0.98] cursor-pointer ${
                viewerSeat.showOption === opt.id
                  ? "bg-amber-500 text-slate-950"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-200"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (!viewerSeat) {
    const pendingSeatReq = table.pendingRequests.find(
      (r) => r.userId === currentUserId && r.type === "seat"
    );
    return (
      <div className="w-full max-w-3xl mx-auto rounded-xl sm:rounded-2xl border border-slate-800 bg-[#121821]/85 px-3 py-2 text-center text-[11px] sm:text-xs text-slate-400">
        {pendingSeatReq ? (
          <span className="text-amber-300 font-medium">
            Seat request sent (Seat #{pendingSeatReq.seatIndex + 1} •{" "}
            {pendingSeatReq.amount.toLocaleString()} chips) — waiting for host approval...
          </span>
        ) : (
          <>
            Spectating — tap any <span className="text-emerald-400 font-semibold">+ Sit</span>{" "}
            seat to join.
          </>
        )}
      </div>
    );
  }

  // Folded player: after the hand ends they may show their own cards
  if (
    viewerSeat.status === "folded" &&
    table.street === "showdown" &&
    table.winners.length > 0 &&
    myHoleCards &&
    myHoleCards.length === 2 &&
    onShowCards
  ) {
    const shownIdx = [0, 1].filter((i) => Boolean(viewerSeat.visibleCards?.[i]));
    const hiddenIdx = [0, 1].filter((i) => !shownIdx.includes(i));
    if (hiddenIdx.length > 0) {
      return (
        <div className="w-full max-w-3xl mx-auto rounded-2xl border border-slate-700 bg-[#121821]/95 px-3 py-2.5 flex flex-col gap-2">
          <span className="text-[11px] sm:text-xs text-slate-300 text-center">
            Bạn đã fold — muốn show bài?
          </span>
          <div className="flex gap-2">
            {hiddenIdx.length === 2 && (
              <button
                type="button"
                onClick={() => onShowCards([0, 1])}
                className="flex-1 min-h-[48px] px-2 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-slate-950 text-xs sm:text-sm font-bold cursor-pointer"
              >
                Show cả 2 lá
              </button>
            )}
            {hiddenIdx.map((i) => (
              <button
                key={i}
                type="button"
                onClick={() => onShowCards([i])}
                className="flex-1 min-h-[48px] px-2 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-[0.98] text-slate-100 text-xs sm:text-sm font-semibold cursor-pointer"
              >
                Show lá {i + 1} ({formatCard(myHoleCards[i])})
              </button>
            ))}
          </div>
        </div>
      );
    }
  }

  // Waiting for turn -> show pre-action checkboxes
  if (!legal) {
    const canPreAct =
      table.street !== "idle" &&
      table.street !== "showdown" &&
      viewerSeat.status === "active";

    if (!canPreAct) {
      return (
        <div className="w-full max-w-3xl mx-auto rounded-xl sm:rounded-2xl border border-slate-800 bg-[#121821]/85 px-3 py-2 flex flex-wrap items-center justify-center gap-2 text-[11px] sm:text-xs text-slate-400">
          {liveHand && (
            <span
              className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                HAND_TIER_BADGE_CLASSES[liveHand.tier]
              }`}
            >
              {liveHand.detail}
            </span>
          )}
          <span>
            {table.paused
              ? "Game is paused."
              : viewerSeat.sittingOut
                ? "You are currently sitting out."
                : table.street !== "idle" && table.street !== "showdown" && !actingName
                  ? "Hand in progress..."
                : actingName
                  ? `Đang chờ ${actingName}...`
                  : "Đang chờ ván tiếp theo..."}
          </span>
        </div>
      );
    }

    const preOptions: Array<{ id: PreAction; label: string }> = [
      { id: "auto_fold", label: "Auto-Fold" },
      { id: "check_fold", label: "Check / Fold" },
      { id: "call_any", label: "Call Any" },
    ];

    return (
      <div className="w-full max-w-3xl mx-auto rounded-xl sm:rounded-2xl border border-slate-800 bg-[#121821]/95 px-2.5 sm:px-4 py-2 flex flex-col sm:flex-row items-center justify-center gap-1.5 sm:gap-3">
        {liveHand && (
          <div className="flex items-center gap-1.5 text-[11px] shrink-0">
            <span className="text-slate-400">Hand:</span>
            <span
              className={`px-2 py-0.5 rounded-md border font-semibold ${
                HAND_TIER_BADGE_CLASSES[liveHand.tier]
              }`}
            >
              {liveHand.detail}
            </span>
          </div>
        )}
        <div className="w-full sm:w-auto flex items-center justify-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar">
          <span className="hidden sm:inline text-xs text-slate-400">Pre-Action:</span>
          {preOptions.map((opt) => {
            const checked = preAction === opt.id;
            return (
              <label
                key={opt.id}
                className={`shrink-0 min-h-[44px] sm:min-h-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium cursor-pointer transition active:scale-[0.98] ${
                  checked
                    ? "bg-emerald-500/20 border-emerald-500/60 text-emerald-300"
                    : "bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-600"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onChangePreAction(checked ? "none" : opt.id)}
                  className="accent-emerald-500"
                />
                {opt.label}
              </label>
            );
          })}
        </div>
      </div>
    );
  }

  // Active turn!
  const canBetOrRaise = legal.canBet || legal.canRaise;
  const clampedBet = Math.max(
    legal.minBetOrRaiseTo,
    Math.min(legal.maxBetOrRaiseTo, Math.floor(betAmount))
  );
  const viewerCommitted = viewerSeat.betThisStreet;
  const potPlusCall = legal.potSize + legal.callAmount;

  const quickPresets = [
    {
      label: "1/3 Pot",
      value: Math.round(table.currentBet + potPlusCall * 0.33),
    },
    {
      label: "1/2 Pot",
      value: Math.round(table.currentBet + potPlusCall * 0.5),
    },
    {
      label: "2/3 Pot",
      value: Math.round(table.currentBet + potPlusCall * 0.67),
    },
    {
      label: "Pot",
      value: Math.round(table.currentBet + potPlusCall),
    },
    {
      label: "All-In",
      value: legal.maxBetOrRaiseTo,
    },
  ].map((p) => ({
    ...p,
    value: Math.max(
      legal.minBetOrRaiseTo,
      Math.min(legal.maxBetOrRaiseTo, Math.max(viewerCommitted + 1, p.value))
    ),
  }));

  return (
    <div className="w-full max-w-4xl mx-auto rounded-2xl border border-emerald-500/40 bg-[#121821]/95 px-2 sm:px-4 py-2 sm:py-3 shadow-2xl space-y-2 sm:space-y-2.5">
      <div className="sm:hidden flex items-center justify-between gap-2 text-[11px]">
        <span className="font-bold text-emerald-300">Tới lượt bạn</span>
        {liveHand && (
          <span
            className={`px-2 py-0.5 rounded-md border font-semibold ${HAND_TIER_BADGE_CLASSES[liveHand.tier]}`}
          >
            {liveHand.detail}
          </span>
        )}
      </div>
      {canBetOrRaise && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {quickPresets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setBetAmount(p.value)}
                className="shrink-0 min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-[11px] sm:text-xs font-semibold text-slate-200 transition cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-1">
            <input
              type="range"
              min={legal.minBetOrRaiseTo}
              max={legal.maxBetOrRaiseTo}
              step={1}
              value={clampedBet}
              onChange={(e) => setBetAmount(Number(e.target.value))}
              className="poker-slider flex-1 min-w-[80px] cursor-pointer"
            />

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setBetAmount(Math.max(legal.minBetOrRaiseTo, clampedBet - bb))
                }
                className="w-11 h-11 sm:w-9 sm:h-9 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 font-bold text-base sm:text-sm flex items-center justify-center cursor-pointer"
                title={`Decrease by ${bb}`}
              >
                -
              </button>
              <input
                ref={betInputRef}
                type="number"
                inputMode="numeric"
                min={legal.minBetOrRaiseTo}
                max={legal.maxBetOrRaiseTo}
                value={clampedBet}
                onChange={(e) => setBetAmount(Number(e.target.value))}
                className="w-20 sm:w-24 h-11 sm:h-9 rounded-lg bg-[#0b0f14] border border-slate-700 px-1.5 py-1 text-center font-mono text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() =>
                  setBetAmount(Math.min(legal.maxBetOrRaiseTo, clampedBet + bb))
                }
                className="w-11 h-11 sm:w-9 sm:h-9 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 font-bold text-base sm:text-sm flex items-center justify-center cursor-pointer"
                title={`Increase by ${bb}`}
              >
                +
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <div className="hidden sm:flex items-center gap-2 text-[11px] text-slate-400">
          {liveHand && (
            <span
              className={`px-2 py-0.5 rounded-md border text-xs font-semibold mr-1 ${
                HAND_TIER_BADGE_CLASSES[liveHand.tier]
              }`}
            >
              {liveHand.detail}
            </span>
          )}
          <span>Shortcuts:</span>
          <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">F</kbd> Fold
          <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">C</kbd> Check/Call
          <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">R</kbd> Raise
        </div>

        <div className="flex flex-1 sm:flex-initial items-center justify-end gap-2">
          {legal.canFold && (
            <button
              type="button"
              onClick={() => onAction("fold")}
              className="flex-1 sm:flex-initial min-h-[52px] sm:min-h-[44px] px-2.5 sm:px-5 py-2 sm:py-2.5 rounded-xl bg-rose-600/90 hover:bg-rose-500 active:scale-[0.98] text-white text-xs sm:text-sm font-bold transition cursor-pointer"
            >
              Fold
            </button>
          )}

          {legal.canCheck && (
            <button
              type="button"
              onClick={() => onAction("check")}
              className="flex-1 sm:flex-initial min-h-[52px] sm:min-h-[44px] px-2.5 sm:px-5 py-2 sm:py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 active:scale-[0.98] text-white text-xs sm:text-sm font-bold transition cursor-pointer"
            >
              Check
            </button>
          )}

          {legal.canCall && (
            <button
              type="button"
              onClick={() => onAction("call")}
              className="flex-1 sm:flex-initial min-h-[52px] sm:min-h-[44px] px-2.5 sm:px-5 py-1.5 sm:py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 active:scale-[0.98] text-white font-bold transition cursor-pointer flex flex-col sm:flex-row items-center justify-center leading-tight gap-0 sm:gap-1.5"
            >
              <span className="text-[11px] sm:text-sm">Call</span>
              <span className="text-xs sm:text-sm font-mono">
                {formatChips(legal.callAmount, bb, showBB)}
              </span>
            </button>
          )}

          {canBetOrRaise && (
            <button
              type="button"
              onClick={() =>
                onAction(
                  clampedBet >= legal.maxBetOrRaiseTo
                    ? "all_in"
                    : legal.canBet
                      ? "bet"
                      : "raise",
                  clampedBet
                )
              }
              className="flex-1 sm:flex-initial min-h-[52px] sm:min-h-[44px] px-2.5 sm:px-5 py-1.5 sm:py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white font-bold transition cursor-pointer flex flex-col sm:flex-row items-center justify-center leading-tight gap-0 sm:gap-1.5"
            >
              <span className="text-[11px] sm:text-sm">
                {clampedBet >= legal.maxBetOrRaiseTo
                  ? "All-In"
                  : legal.canBet
                    ? "Bet"
                    : "Raise"}
              </span>
              <span className="text-xs sm:text-sm font-mono">
                {formatChips(
                  clampedBet >= legal.maxBetOrRaiseTo ? legal.maxBetOrRaiseTo : clampedBet,
                  bb,
                  showBB
                )}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

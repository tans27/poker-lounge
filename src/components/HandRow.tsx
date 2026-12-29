import { Play } from "lucide-react";
import type { HandHistoryRecord } from "../../shared/types.ts";
import { suitToSymbol, formatRank } from "../../shared/cards.ts";
import { useLang } from "../contexts/LanguageContext.tsx";
import { formatChips } from "../lib/format.ts";
import { canReplay } from "../lib/handReplay.ts";

/** One finished hand in a list. Tap it to watch the hand again. */
export function HandRow({
  hand,
  bb = hand.bigBlind,
  showBB = false,
  onReplay,
}: {
  hand: HandHistoryRecord;
  bb?: number;
  showBB?: boolean;
  onReplay: (hand: HandHistoryRecord) => void;
}) {
  const { t } = useLang();
  const playable = canReplay(hand);
  const winners = [...new Set(hand.winners.map((w) => w.displayName))].join(", ");
  return (
    <button
      type="button"
      disabled={!playable}
      onClick={() => onReplay(hand)}
      aria-label={`${t("Replay hand")} #${hand.handNumber}`}
      className="w-full flex items-center gap-2.5 min-[360px]:gap-3 rounded-2xl bg-well enabled:hover:bg-well-2 px-3 py-2.5 text-left cursor-pointer disabled:cursor-default"
    >
      <span
        className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center ${
          playable ? "bg-key text-on-key" : "bg-well-2 text-ink-3"
        }`}
      >
        <Play className="w-4 h-4" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block truncate text-sm font-semibold text-ink">{winners}</span>
        <span className="block truncate text-xs text-ink-2">
          #{hand.handNumber} · Pot {formatChips(hand.potTotal, bb, showBB)}
          {!playable && ` · ${t("No replay")}`}
        </span>
      </span>
      <span className="shrink-0 flex gap-0.5">
        {hand.board.map((c) => (
          <span
            key={`${c.rank}${c.suit}`}
            className={`w-[18px] min-[360px]:w-6 h-8 rounded bg-white border border-black/10 flex flex-col items-center justify-center text-[11px] leading-3 font-bold ${
              c.suit === "h" || c.suit === "d" ? "text-[#c8102e]" : "text-[#17181c]"
            }`}
          >
            {formatRank(c.rank)}
            <span className="text-[10px] leading-3">{suitToSymbol(c.suit)}</span>
          </span>
        ))}
      </span>
    </button>
  );
}

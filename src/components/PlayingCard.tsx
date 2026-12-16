import type { Card } from "../../shared/types.ts";
import { rankToChar, suitToSymbol } from "../../shared/cards.ts";

interface PlayingCardProps {
  card?: Card | null;
  faceDown?: boolean;
  fourColor?: boolean;
  size?: "xs" | "sm" | "md" | "lg";
  ghost?: boolean;
  animate?: boolean;
  delayMs?: number;
}

const SIZE_CLASSES: Record<NonNullable<PlayingCardProps["size"]>, string> = {
  xs: "w-6 h-8 sm:w-7 sm:h-10 text-[9px] sm:text-[10px] rounded",
  sm: "w-8 h-[46px] sm:w-9 sm:h-[52px] text-[11px] sm:text-xs rounded-md",
  md: "w-11 h-16 sm:w-14 sm:h-20 text-sm sm:text-base rounded-lg",
  lg: "w-14 h-20 sm:w-16 sm:h-[90px] text-base sm:text-lg rounded-lg",
};

export function PlayingCard({
  card,
  faceDown = false,
  fourColor = false,
  size = "md",
  ghost = false,
  animate = true,
  delayMs = 0,
}: PlayingCardProps) {
  const sizeClass = SIZE_CLASSES[size];
  const animClass = animate ? "animate-card-deal" : "";
  const animStyle = animate && delayMs > 0 ? { animationDelay: `${delayMs}ms` } : undefined;

  if (faceDown || !card) {
    return (
      <div
        style={animStyle}
        className={`${sizeClass} ${animClass} card-back-pattern border border-slate-500/40 shadow-md flex items-center justify-center select-none`}
      >
        <div className="w-3/4 h-3/4 rounded border border-sky-400/20" />
      </div>
    );
  }

  const colorClass = (() => {
    if (card.suit === "h") return "text-rose-600";
    if (card.suit === "d") return fourColor ? "text-blue-600" : "text-rose-600";
    if (card.suit === "c") return fourColor ? "text-emerald-600" : "text-slate-900";
    return "text-slate-900";
  })();

  const rankStr = rankToChar(card.rank);
  const suitStr = suitToSymbol(card.suit);
  const isCompact = size === "xs" || size === "sm";

  return (
    <div
      style={animStyle}
      className={`${sizeClass} ${animClass} bg-slate-50 border border-slate-300 shadow-lg flex flex-col justify-between ${
        isCompact ? "p-0.5 sm:p-1" : "p-1 sm:p-1.5"
      } font-bold select-none transition-transform duration-200 ${colorClass} ${
        ghost ? "opacity-70 ring-2 ring-amber-400/60 border-dashed" : ""
      }`}
    >
      <div className="leading-none flex flex-col items-center w-fit">
        <span>{rankStr}</span>
        {!isCompact && <span className="text-[0.8em] leading-none">{suitStr}</span>}
      </div>
      <div className="self-center text-[1.3em] leading-none">{suitStr}</div>
      {!isCompact && (
        <div className="leading-none flex flex-col items-center w-fit self-end rotate-180">
          <span>{rankStr}</span>
        </div>
      )}
    </div>
  );
}

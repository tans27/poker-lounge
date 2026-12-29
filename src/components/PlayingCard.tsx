import type { CSSProperties } from "react";
import type { Card } from "../../shared/types.ts";
import { formatRank, suitToSymbol } from "../../shared/cards.ts";

interface PlayingCardProps {
  card?: Card | null;
  faceDown?: boolean;
  fourColor?: boolean;
  size?: "xs" | "sm" | "md" | "lg" | "hero";
  ghost?: boolean;
  animate?: boolean;
  delayMs?: number;
  dealOffset?: { x: number; y: number; rotate?: number };
  flipOnMount?: boolean;
  highlight?: boolean;
}

// 5:7 ratio everywhere; widths scale with the viewport (clamp + vw).
const SIZE_CLASSES: Record<NonNullable<PlayingCardProps["size"]>, string> = {
  xs: "w-[clamp(28px,7.4vw,36px)] h-[calc(clamp(28px,7.4vw,36px)*1.4)] text-[clamp(11px,3vw,14px)] rounded",
  sm: "w-[clamp(34px,9vw,44px)] h-[calc(clamp(34px,9vw,44px)*1.4)] text-[clamp(13px,3.6vw,17px)] rounded-md",
  md: "w-[clamp(44px,12.5vw,72px)] h-[calc(clamp(44px,12.5vw,72px)*1.4)] text-[clamp(16px,4.6vw,24px)] rounded-lg",
  lg: "w-14 h-20 sm:w-16 sm:h-[90px] text-base sm:text-lg rounded-lg",
  hero: "w-[clamp(60px,16vw,84px)] h-[calc(clamp(60px,16vw,84px)*1.4)] text-[clamp(20px,5.8vw,30px)] rounded-lg",
};

const RADIUS_CLASSES: Record<NonNullable<PlayingCardProps["size"]>, string> = {
  xs: "rounded",
  sm: "rounded-md",
  md: "rounded-lg",
  lg: "rounded-lg",
  hero: "rounded-lg",
};

export function PlayingCard({
  card,
  faceDown = false,
  fourColor = false,
  size = "md",
  ghost = false,
  animate = true,
  delayMs = 0,
  dealOffset,
  flipOnMount = false,
  highlight = false,
}: PlayingCardProps) {
  const sizeClass = SIZE_CLASSES[size];
  const radiusClass = RADIUS_CLASSES[size];
  const isFaceDown = faceDown || !card;
  const isCompact = size === "xs" || size === "sm";

  const colorClass = (() => {
    if (!card) return "text-slate-900";
    if (card.suit === "h") return "text-rose-600";
    if (card.suit === "d") return fourColor ? "text-blue-600" : "text-rose-600";
    if (card.suit === "c") return fourColor ? "text-emerald-600" : "text-slate-900";
    return "text-slate-900";
  })();

  const rankStr = card ? formatRank(card.rank) : "";
  const isTen = card?.rank === 10;
  const suitStr = card ? suitToSymbol(card.suit) : "";

  const sceneStyle = animate
    ? ({
        "--deal-x": `${dealOffset?.x ?? 0}px`,
        "--deal-y": `${dealOffset?.y ?? -24}px`,
        "--deal-rot": `${dealOffset?.rotate ?? -8}deg`,
        animationDelay: delayMs > 0 ? `${delayMs}ms` : undefined,
      } as CSSProperties)
    : undefined;

  const innerFlipStyle =
    !isFaceDown && flipOnMount && delayMs > 0
      ? ({ animationDelay: `${delayMs}ms` } as CSSProperties)
      : undefined;

  return (
    <div
      style={sceneStyle}
      className={`${sizeClass} card-3d-scene select-none shrink-0 ${
        animate ? "animate-card-deal-fly" : ""
      }`}
    >
      <div
        style={innerFlipStyle}
        className={`card-3d-inner ${
          isFaceDown ? "is-face-down" : flipOnMount ? "animate-card-flip-in" : ""
        }`}
      >
        {/* Front Face */}
        <div
          className={`card-3d-face overflow-hidden ${radiusClass} bg-slate-50 border border-slate-300 shadow-lg flex flex-col justify-between ${
            isCompact ? "p-0.5 sm:p-1" : "p-1 sm:p-1.5"
          } font-bold ${colorClass} ${
            ghost ? "opacity-70 ring-2 ring-amber-400/60 border-dashed" : ""
          } ${highlight ? "card-winner-glow" : ""}`}
        >
          <div className="leading-none flex flex-col items-center w-fit">
            <span className={isTen ? "tracking-tighter text-[0.86em]" : undefined}>{rankStr}</span>
            {!isCompact && <span className="text-[0.8em] leading-none">{suitStr}</span>}
          </div>
          <div className="self-center text-[1.3em] leading-none">{suitStr}</div>
          {!isCompact && (
            <div className="leading-none flex flex-col items-center w-fit self-end rotate-180">
              <span className={isTen ? "tracking-tighter text-[0.86em]" : undefined}>{rankStr}</span>
            </div>
          )}
        </div>

        {/* Back Face */}
        <div
          className={`card-3d-face card-3d-back ${radiusClass} card-back-pattern border border-slate-400/40 shadow-md flex items-center justify-center`}
        >
          <div className="w-3/4 h-3/4 rounded border border-sky-400/25 flex items-center justify-center">
            <div className="w-1.5 h-1.5 rotate-45 bg-sky-300/35" />
          </div>
        </div>
      </div>
    </div>
  );
}

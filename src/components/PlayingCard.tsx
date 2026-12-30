import type { CSSProperties } from "react";
import type { Card } from "../../shared/types.ts";
import { formatRank, suitToSymbol } from "../../shared/cards.ts";

interface PlayingCardProps {
  card?: Card | null;
  faceDown?: boolean;
  fourColor?: boolean;
  /** "seat": tucked in behind a name box, so rank and suit are side by side at the top. */
  size?: "xs" | "sm" | "md" | "lg" | "hero" | "seat";
  ghost?: boolean;
  animate?: boolean;
  delayMs?: number;
  dealOffset?: { x: number; y: number; rotate?: number };
  flipOnMount?: boolean;
  highlight?: boolean;
  /** Not part of the winning hand. */
  dimmed?: boolean;
}

// 5:7 ratio everywhere. The table sets --card-xs / --card-md / --card-hero.
const SIZE_CLASSES: Record<NonNullable<PlayingCardProps["size"]>, string> = {
  xs: "w-[var(--card-xs,32px)] h-[calc(var(--card-xs,32px)*1.4)] text-[length:calc(var(--card-xs,32px)*0.42)] rounded",
  sm: "w-[clamp(34px,9vw,44px)] h-[calc(clamp(34px,9vw,44px)*1.4)] text-[clamp(13px,3.6vw,17px)] rounded-md",
  md: "w-[var(--card-md,56px)] h-[calc(var(--card-md,56px)*1.4)] text-[length:calc(var(--card-md,56px)*0.36)] rounded-lg",
  lg: "w-14 h-20 sm:w-16 sm:h-[90px] text-base sm:text-lg rounded-lg",
  seat: "w-[var(--card-seat,28px)] h-[calc(var(--card-seat,28px)*1.4)] text-[length:calc(var(--card-seat,28px)*0.44)] rounded transition-[width,height] duration-200",
  hero: "w-[var(--card-hero,72px)] h-[calc(var(--card-hero,72px)*1.4)] text-[length:calc(var(--card-hero,72px)*0.36)] rounded-lg",
};

const RADIUS_CLASSES: Record<NonNullable<PlayingCardProps["size"]>, string> = {
  xs: "rounded",
  sm: "rounded-md",
  md: "rounded-lg",
  lg: "rounded-lg",
  hero: "rounded-lg",
  seat: "rounded",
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
  dimmed = false,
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
          className={`card-3d-face card-3d-front overflow-hidden ${radiusClass} bg-slate-50 border border-slate-300 shadow-lg flex flex-col justify-between ${
            size === "seat" ? "p-0.5" : isCompact ? "p-0.5 sm:p-1" : "p-1 sm:p-1.5"
          } font-bold ${colorClass} ${
            ghost ? "opacity-70 ring-2 ring-amber-400/60 border-dashed" : ""
          } ${highlight ? "card-winner-glow" : ""}`}
        >
          {size === "seat" ? (
            <div className="leading-[1.1] flex items-center justify-center whitespace-nowrap">
              <span className={isTen ? "tracking-tighter" : undefined}>{rankStr}</span>
              <span>{suitStr}</span>
            </div>
          ) : (
            <>
              <div className="leading-none flex flex-col items-center w-fit">
                <span className={isTen ? "tracking-tighter text-[0.86em]" : undefined}>{rankStr}</span>
                {!isCompact && <span className="text-[0.8em] leading-none">{suitStr}</span>}
              </div>
              <div
                className={`leading-none ${isCompact ? "self-center text-[1.3em]" : "self-end text-[1.7em]"}`}
              >
                {suitStr}
              </div>
            </>
          )}
          {dimmed && <div className="absolute inset-0 bg-black/50" />}
        </div>

        {/* Back Face */}
        <div
          className={`card-3d-face card-3d-back ${radiusClass} card-back-pattern shadow-md`}
        />
      </div>
    </div>
  );
}

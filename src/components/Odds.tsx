import { useEffect, useRef, useState } from "react";
import { useLang } from "../contexts/LanguageContext.tsx";
import { formatEquity } from "../lib/equity.ts";

/** Shorter than the pause between the last card and the winner. */
const COUNT_MS = 500;

/** Counts from the number on screen to the new one. Only a new text is drawn, not every frame. */
function useCounting(target: number): string {
  const [shown, setShown] = useState(() => formatEquity(target));
  const current = useRef(target);

  useEffect(() => {
    const from = current.current;
    if (from === target) return;
    const show = (value: number) => {
      current.current = value;
      setShown(formatEquity(value));
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      show(target);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function step(time) {
      const t = Math.min(1, Math.max(0, (time - start) / COUNT_MS));
      show(t === 1 ? target : from + (target - from) * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return shown;
}

/** Chance to win. The same badge at the table and in a replay. */
export function Odds({ share, className }: { share: number; className: string }) {
  const { t } = useLang();
  return (
    <span
      title={t("Chance to win")}
      className={`rounded-full text-center font-extrabold tabular-nums whitespace-nowrap transition-colors duration-500 ${className}`}
    >
      {useCounting(share)}
    </span>
  );
}

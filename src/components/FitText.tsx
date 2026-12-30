import { useLayoutEffect, useRef } from "react";

/** One line that gets smaller until it fits the width; cut off only below the minimum size. */
export function FitText({
  text,
  width,
  size,
  min,
  title,
  className = "",
}: {
  text: string;
  /** Room in px. */
  width: number;
  /** Normal and smallest font size in px. */
  size: number;
  min: number;
  title?: string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);

  // Measured, because every phone has its own font
  useLayoutEffect(() => {
    let live = true;
    const fit = () => {
      const el = ref.current;
      if (!live || !el) return;
      el.style.fontSize = `${size}px`;
      // scrollWidth is rounded: count one more pixel, or the last digit gets cut off
      const needed = el.scrollWidth + 1;
      if (needed > width) {
        el.style.fontSize = `${Math.max(min, Math.floor((size * width * 10) / needed) / 10)}px`;
      }
    };
    fit();
    void document.fonts?.ready.then(fit);
    return () => {
      live = false;
    };
  }, [text, width, size, min]);

  return (
    <span ref={ref} title={title} style={{ maxWidth: width }} className={`block truncate ${className}`}>
      {text}
    </span>
  );
}

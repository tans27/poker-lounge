import { useEffect, useRef, useState } from "react";

const CONFIRM_WINDOW_MS = 3000;
/** A quick double tap is one mistake, not a confirmation. */
const MIN_GAP_MS = 350;

/** First press asks, a second press within 3 seconds runs the action. */
export function useConfirmTap(action: () => void) {
  const [asking, setAsking] = useState(false);
  const askedAt = useRef(0);

  useEffect(() => {
    if (!asking) return;
    const timer = window.setTimeout(() => setAsking(false), CONFIRM_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [asking]);

  const press = () => {
    if (!asking) {
      askedAt.current = Date.now();
      setAsking(true);
    } else if (Date.now() - askedAt.current >= MIN_GAP_MS) {
      setAsking(false);
      action();
    }
  };

  return { asking, press };
}

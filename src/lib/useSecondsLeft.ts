import { useEffect, useState } from "react";

const secondsUntil = (deadline: number | null) =>
  deadline === null ? null : Math.max(0, Math.ceil((deadline - Date.now()) / 1000));

export function useSecondsLeft(deadline: number | null): number | null {
  const [seconds, setSeconds] = useState(() => secondsUntil(deadline));

  useEffect(() => {
    setSeconds(secondsUntil(deadline));
    if (deadline === null) return;
    const id = window.setInterval(() => setSeconds(secondsUntil(deadline)), 200);
    return () => window.clearInterval(id);
  }, [deadline]);

  return seconds;
}

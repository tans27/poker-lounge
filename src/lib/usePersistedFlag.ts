import { useCallback, useState } from "react";

/** A boolean display preference that survives reloads. */
export function usePersistedFlag(key: string): [boolean, () => void] {
  const storageKey = `poker_lounge_${key}`;
  const [value, setValue] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === "1";
    } catch {
      return false;
    }
  });
  const toggle = useCallback(() => {
    const next = !value;
    setValue(next);
    try {
      localStorage.setItem(storageKey, next ? "1" : "0");
    } catch {
      // Storage unavailable: the preference just lasts for this visit
    }
  }, [storageKey, value]);
  return [value, toggle];
}

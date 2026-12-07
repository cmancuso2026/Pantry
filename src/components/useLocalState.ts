"use client";

import { useEffect, useState } from "react";

/** State mirrored to localStorage (same keys the legacy page used). Hydrates after mount to avoid SSR mismatch. */
export function useLocalState<T>(key: string, initial: T): [T, (fn: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    try {
      const v = localStorage.getItem(key);
      if (v) setValue(JSON.parse(v) as T);
    } catch {
      /* ignore */
    }
    setLoaded(true);
  }, [key]);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  }, [key, value, loaded]);
  return [value, setValue];
}

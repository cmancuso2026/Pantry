"use client";

import { useEffect, useRef, useState } from "react";

/** "Keep screen on" (Screen Wake Lock), ported from the legacy page. Hidden where unsupported. */
export function WakeButton() {
  const [supported, setSupported] = useState(false);
  const [on, setOn] = useState(false);
  const [label, setLabel] = useState("Keep screen on");
  const lock = useRef<WakeLockSentinel | null>(null);
  const want = useRef(false);

  useEffect(() => {
    setSupported("wakeLock" in navigator);
    const onVis = () => {
      if (!document.hidden && want.current && (!lock.current || lock.current.released)) void acquire();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function acquire() {
    try {
      const l = await navigator.wakeLock.request("screen");
      lock.current = l;
      setOn(true);
      setLabel("Screen stays on");
      l.addEventListener("release", () => {
        if (!document.hidden) {
          lock.current = null;
          want.current = false;
          setOn(false);
          setLabel("Keep screen on");
        }
      });
    } catch {
      lock.current = null;
      setOn(false);
      setLabel("Screen lock unavailable");
    }
  }

  if (!supported) return null;
  return (
    <button
      className="pillbtn wake"
      id="wake"
      type="button"
      aria-pressed={on}
      onClick={async () => {
        if (lock.current) {
          const l = lock.current;
          lock.current = null;
          want.current = false;
          await l.release().catch(() => {});
          setOn(false);
          setLabel("Keep screen on");
        } else {
          want.current = true;
          void acquire();
        }
      }}
    >
      <span className="dot" />
      <span id="wakeLbl">{label}</span>
    </button>
  );
}

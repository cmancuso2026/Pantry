"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { mentionedIn } from "@/lib/cook";
import type { RecipeSnapshot } from "@/lib/recipe/schema";
import { fmtClock, parseDuration } from "@/lib/time";

interface Timer {
  total: number;
  /** epoch ms when it ends while running */
  endsAt: number | null;
  /** seconds left while paused */
  left: number;
  done: boolean;
}

function beep() {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    [0, 0.35, 0.7].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.25);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.3);
    });
    setTimeout(() => ctx.close(), 1500);
  } catch {
    /* no audio */
  }
  navigator.vibrate?.([300, 150, 300]);
}

/** Cook mode (SPEC §8): one step at a time, big type, tappable timers, screen kept on. */
export function CookMode({ recipe: r }: { recipe: RecipeSnapshot }) {
  const [i, setI] = useState(0);
  const [drawer, setDrawer] = useState(false);
  const [timers, setTimers] = useState<Record<number, Timer>>({});
  const [now, setNow] = useState(() => Date.now());
  const [wake, setWake] = useState<"on" | "off" | "unsupported">("off");
  const finished = i >= r.steps.length;
  const step = r.steps[Math.min(i, r.steps.length - 1)]!;

  // Keep the screen on while cooking.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    const acquire = async () => {
      if (!("wakeLock" in navigator)) return setWake("unsupported");
      try {
        lock = await navigator.wakeLock.request("screen");
        if (!alive) return void lock.release();
        setWake("on");
        lock.addEventListener("release", () => alive && setWake("off"));
      } catch {
        setWake("off");
      }
    };
    void acquire();
    const onVis = () => document.visibilityState === "visible" && void acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      void lock?.release().catch(() => {});
    };
  }, []);

  // Tick running timers.
  const running = Object.values(timers).some((t) => t.endsAt && !t.done);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [running]);
  const fired = useRef(new Set<number>());
  useEffect(() => {
    for (const [k, t] of Object.entries(timers)) {
      const n = Number(k);
      if (t.endsAt && !t.done && t.endsAt <= now && !fired.current.has(n)) {
        fired.current.add(n);
        beep();
        setTimers((all) => ({ ...all, [n]: { ...all[n]!, done: true, endsAt: null, left: 0 } }));
      }
    }
  }, [now, timers]);

  const go = useCallback((n: number) => setI(Math.max(0, Math.min(r.steps.length, n))), [r.steps.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(i + 1);
      if (e.key === "ArrowLeft") go(i - 1);
      if (e.key === "Escape") setDrawer(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [i, go]);
  const touch = useRef({ x: 0, y: 0 });

  const dur = useMemo(() => parseDuration(step.timer), [step.timer]);
  const timer = timers[i];
  const leftOf = (t: Timer) => (t.endsAt ? Math.max(0, (t.endsAt - now) / 1000) : t.left);
  const startTimer = () => {
    if (!dur) return;
    fired.current.delete(i);
    const left = timer && !timer.done ? timer.left : dur.min;
    setNow(Date.now());
    setTimers((all) => ({ ...all, [i]: { total: dur.min, endsAt: Date.now() + left * 1000, left, done: false } }));
  };
  const pauseTimer = () => setTimers((all) => ({ ...all, [i]: { ...all[i]!, left: leftOf(all[i]!), endsAt: null } }));
  const resetTimer = () => {
    fired.current.delete(i);
    setTimers((all) => {
      const next = { ...all };
      delete next[i];
      return next;
    });
  };

  const hits = useMemo(() => (finished ? new Set<string>() : mentionedIn(step, r)), [finished, step, r]);
  const others = Object.entries(timers).filter(([k, t]) => Number(k) !== i && (t.endsAt || t.done));

  return (
    <div
      className="cook"
      onTouchStart={(e) => (touch.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY })}
      onTouchEnd={(e) => {
        const dx = e.changedTouches[0]!.clientX - touch.current.x;
        const dy = e.changedTouches[0]!.clientY - touch.current.y;
        if (!drawer && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) go(i + (dx < 0 ? 1 : -1));
      }}
    >
      <header className="cook-top">
        <a className="pillbtn" href={`/r/${r.id}`}>
          ✕ Exit
        </a>
        <div className="cook-title">
          <strong>{r.title}</strong>
          <span>{finished ? "All steps done" : `Step ${i + 1} of ${r.steps.length}`}</span>
        </div>
        <span className={`wake-note${wake === "on" ? " on" : ""}`} title="Screen Wake Lock">
          {wake === "on" ? "Screen stays on" : wake === "unsupported" ? "" : "Screen may sleep"}
        </span>
      </header>
      <div className="cook-progress" aria-hidden="true">
        <span style={{ width: `${(Math.min(i + 1, r.steps.length) / r.steps.length) * 100}%` }} />
      </div>
      {others.length ? (
        <div className="cook-others" aria-label="Other timers">
          {others.map(([k, t]) => (
            <button key={k} type="button" className={`chip${t.done ? " ring" : ""}`} onClick={() => go(Number(k))}>
              Step {Number(k) + 1} · {t.done ? "done!" : fmtClock(leftOf(t))}
            </button>
          ))}
        </div>
      ) : null}

      <main className="cook-step" aria-live="polite">
        {finished ? (
          <>
            <p className="cook-sub">Nice work</p>
            <p className="cook-text">That&apos;s every step. Enjoy!</p>
            <a className="primary" href={`/r/${r.id}`} style={{ textDecoration: "none", alignSelf: "start" }}>
              Back to the recipe
            </a>
          </>
        ) : (
          <>
            {step.subtitle ? <p className="cook-sub">{step.subtitle}</p> : null}
            <p className="cook-text">{step.text}</p>
            {step.timer ? (
              dur ? (
                <div className={`cook-timer${timer?.done ? " done" : ""}`}>
                  <span className="cook-clock" role="timer" aria-live="off">
                    {timer ? (timer.done ? "Done!" : fmtClock(leftOf(timer))) : fmtClock(dur.min)}
                  </span>
                  <span className="cook-timer-label">{step.timer}</span>
                  <div className="actions">
                    {!timer || (!timer.endsAt && !timer.done) ? (
                      <button type="button" className="primary" onClick={startTimer}>
                        {timer ? "Resume" : "Start timer"}
                      </button>
                    ) : timer.endsAt ? (
                      <button type="button" className="secondary" onClick={pauseTimer}>
                        Pause
                      </button>
                    ) : null}
                    {timer ? (
                      <button type="button" className="secondary" onClick={resetTimer}>
                        Reset
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <p className="cook-timer-label solo">{step.timer}</p>
              )
            ) : null}
          </>
        )}
      </main>

      <footer className="cook-nav">
        <button type="button" className="secondary" onClick={() => go(i - 1)} disabled={i === 0}>
          ← Back
        </button>
        <button type="button" className="secondary" onClick={() => setDrawer(true)} aria-expanded={drawer}>
          Ingredients
        </button>
        <button type="button" className="primary" onClick={() => go(i + 1)} disabled={finished}>
          {i === r.steps.length - 1 ? "Finish" : "Next →"}
        </button>
      </footer>

      {drawer ? (
        <div className="cook-drawer" role="dialog" aria-label="Ingredients" onClick={(e) => e.target === e.currentTarget && setDrawer(false)}>
          <div className="sheet">
            <div className="panel-head">
              <h2>Ingredients</h2>
              <button type="button" className="pillbtn" onClick={() => setDrawer(false)}>
                Close
              </button>
            </div>
            {hits.size ? <p className="status">Highlighted: mentioned in this step.</p> : null}
            {r.groups.map((g, gi) => (
              <div key={gi} className="group">
                <h4>{g.name}</h4>
                <ul>
                  {g.ingredients.map((ing, ii) => (
                    <li key={ii} className={hits.has(`${gi}-${ii}`) ? "hit" : undefined}>
                      {ing.displayText}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

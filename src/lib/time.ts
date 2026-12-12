/**
 * Reads durations out of the recipe's own time/timer strings ("About 1 hr 20 min",
 * "2–3 min", "4 min per side", "2½ hr"). Read-only: the strings are never changed.
 * Returns null when there's no clear duration ("Until 115°F inside").
 */
const FRAC: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3 };
const num = (s: string) => {
  const m = /^(\d+(?:\.\d+)?)?([½¼¾⅓⅔])?$/.exec(s);
  if (!m || (!m[1] && !m[2])) return NaN;
  return (m[1] ? Number(m[1]) : 0) + (m[2] ? FRAC[m[2]]! : 0);
};

export interface Duration {
  /** seconds */
  min: number;
  max: number;
}

export function parseDuration(text: string | null | undefined): Duration | null {
  if (!text) return null;
  const t = text.toLowerCase().replace(/about|approx\.?|~/g, " ");
  const re = /(\d+(?:\.\d+)?[½¼¾⅓⅔]?|[½¼¾⅓⅔])(?:\s*[–-]\s*(\d+(?:\.\d+)?[½¼¾⅓⅔]?|[½¼¾⅓⅔]))?\s*(hours?|hrs?|h\b|minutes?|mins?|m\b|seconds?|secs?|s\b)/g;
  let lo = 0;
  let hi = 0;
  let found = false;
  for (const m of t.matchAll(re)) {
    const a = num(m[1]!);
    const b = m[2] ? num(m[2]) : a;
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    const unit = m[3]!.startsWith("h") ? 3600 : m[3]!.startsWith("s") ? 1 : 60;
    lo += a * unit;
    hi += b * unit;
    found = true;
  }
  return found && hi > 0 ? { min: Math.round(lo), max: Math.round(hi) } : null;
}

/** Upper bound in minutes (for "max time" filters). */
export const maxMinutes = (text: string | null | undefined) => {
  const d = parseDuration(text);
  return d ? Math.ceil(d.max / 60) : null;
};

export const fmtClock = (secs: number) => {
  const s = Math.max(0, Math.round(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};

/**
 * A recipe's time in one short, consistent form for lists ("45 min", "1 hr 20 min").
 * Display only: worked out from the recipe's own time text, which is never changed
 * (the recipe page still shows it in full). Prep + cook are added up; notes in
 * parentheses ("plus 20-30 minutes resting") are left out. Null when unclear.
 */
export function shortTime(text: string | null | undefined): string | null {
  if (!text) return null;
  const d = parseDuration(text.replace(/\([^)]*\)/g, " "));
  if (!d || d.min < 60) return null;
  const total = Math.round(d.min / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h} hr${m ? ` ${m} min` : ""}` : `${m} min`;
}

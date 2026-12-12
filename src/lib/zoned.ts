/**
 * Time-zone helpers without a date library. Receipts print local wall-clock time;
 * Pantry stores UTC and groups by month in APP_TIMEZONE.
 */

function partsIn(date: Date, tz: string) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year!, mo: +p.month!, d: +p.day!, h: +p.hour!, mi: +p.minute!, s: +p.second! };
}

/** "2026-10-24T16:27" in tz → the UTC instant. */
export function zonedToUtc(local: string, tz: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) throw new Error(`Not a local date-time: ${local}`);
  const want = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  let t = want;
  // Two passes settle the offset, including across DST changes.
  for (let i = 0; i < 2; i++) {
    const p = partsIn(new Date(t), tz);
    const seen = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
    t += want - seen;
  }
  return new Date(t);
}

/** "2026-10" for the month the instant falls in, in tz. */
export function monthOf(date: Date, tz: string): string {
  const p = partsIn(date, tz);
  return `${p.y}-${String(p.mo).padStart(2, "0")}`;
}

/** "2026-10-24" in tz. */
export function dayOf(date: Date, tz: string): string {
  const p = partsIn(date, tz);
  return `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/** The last n months ending with the month of `now`, oldest first. */
export function lastMonths(now: Date, n: number, tz: string): string[] {
  const p = partsIn(now, tz);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(p.y, p.mo - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

export const monthLabel = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
};

export const fmtDay = (d: Date, tz: string) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: tz });

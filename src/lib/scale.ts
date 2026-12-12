/**
 * Servings scaling for the recipe card. Only the number at the start of an
 * ingredient line is scaled ("2 lbs ground beef" ×2 → "4 lbs ground beef"); the
 * stored recipe never changes. Lines without a leading amount ("Salt to taste",
 * "Pinch of salt") stay as written and are reported as not scaled.
 */
import { fmtNum } from "./shopping";

const VULGAR: Record<string, number> = { "¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125, "⅜": 0.375, "⅝": 0.625, "⅞": 0.875 };
const V = Object.keys(VULGAR).join("");

// One amount: "2", "1.5", "1½", "½", "1 1/2", "1/2".
const AMOUNT = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?[${V}]?|[${V}])`;
const LEAD = new RegExp(String.raw`^(${AMOUNT})(?:\s*(?:–|-|to)\s*(${AMOUNT}))?(?=\s|$)`);

function value(s: string): number {
  s = s.trim();
  const mixed = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = s.match(/^(\d+)\/(\d+)$/);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  const last = s.slice(-1);
  if (last in VULGAR) return (s.length > 1 ? Number(s.slice(0, -1)) : 0) + VULGAR[last]!;
  return Number(s);
}

// Unit words that change with the amount (singular ↔ plural).
const UNITS: [string, string][] = [
  ["cup", "cups"], ["lb", "lbs"], ["pound", "pounds"], ["ounce", "ounces"], ["can", "cans"], ["clove", "cloves"],
  ["stick", "sticks"], ["pack", "packs"], ["packet", "packets"], ["stalk", "stalks"], ["slice", "slices"],
  ["wedge", "wedges"], ["cube", "cubes"], ["sprig", "sprigs"], ["bunch", "bunches"], ["head", "heads"],
  ["piece", "pieces"], ["fillet", "fillets"], ["jar", "jars"], ["bag", "bags"], ["box", "boxes"], ["bottle", "bottles"],
];
const SINGULAR = new Map(UNITS.map(([s, p]) => [p, s]));
const PLURAL = new Map(UNITS);

function fixUnit(rest: string, n: number): string {
  const m = rest.match(/^(\s+)([A-Za-z]+)(\b[\s\S]*)$/);
  if (!m) return rest;
  const word = m[2]!;
  const lower = word.toLowerCase();
  let next = word;
  if (n > 1 && PLURAL.has(lower)) next = PLURAL.get(lower)!;
  else if (n <= 1 && SINGULAR.has(lower)) next = SINGULAR.get(lower)!;
  if (next === word || word !== lower) return rest; // leave capitalised words alone
  return m[1] + next + m[3];
}

export interface Scaled {
  text: string;
  /** False when the line has no leading amount and was left as written. */
  scaled: boolean;
}

export function scaleText(text: string, factor: number): Scaled {
  if (factor === 1) return { text, scaled: true };
  const m = text.match(LEAD);
  if (!m) return { text, scaled: false };
  const a = value(m[1]!) * factor;
  const b = m[2] ? value(m[2]) * factor : null;
  const amount = fmtNum(a) + (b !== null ? "–" + fmtNum(b) : "");
  return { text: amount + fixUnit(text.slice(m[0].length), b ?? a), scaled: true };
}

/** The amount at the start of an ingredient line ("1½ cups rice" → 1.5, "1–2 tbsp" → 1) and the rest of the line. */
export function leadingAmount(text: string): { qty: number | null; rest: string } {
  const t = text.trim();
  const m = t.match(LEAD);
  if (!m) return { qty: null, rest: t };
  const q = value(m[1]!);
  return { qty: Number.isFinite(q) ? q : null, rest: t.slice(m[0].length).trim() };
}

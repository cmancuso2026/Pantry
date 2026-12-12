/**
 * Spending, item history and suggestions, all worked out from saved receipts
 * (no AI here). Meal ideas only ever list Pantry's own recipes.
 * (No "server-only" import so tests can drive it.)
 */
import type { PrismaClient } from "@prisma/client";
import { dayOf, lastMonths, monthOf } from "../../lib/zoned";
import { DEFAULT_STAPLES } from "../../lib/list";
import { FOOD_CATEGORIES } from "./ai";

export interface Purchase {
  receiptId: string;
  store: string;
  at: Date;
  kind: string;
  text: string;
  key: string;
  priceCents: number | null;
}
export interface Info {
  name: string | null;
  category: string | null;
  detail: string | null;
  source: string;
}
export interface ReceiptTotal {
  id: string;
  store: string;
  storeName: string;
  at: Date;
  totalCents: number | null;
  subtotalCents: number | null;
}

export const UNSORTED = "Not sorted yet";
const DAY = 86_400_000;

export async function loadPurchases(db: PrismaClient) {
  const receipts = await db.receipt.findMany({
    where: { purchasedAt: { not: null } },
    include: { lines: { orderBy: { position: "asc" } } },
    orderBy: { purchasedAt: "asc" },
  });
  const infoRows = await db.itemInfo.findMany();
  const info = new Map<string, Info>(infoRows.map((r) => [r.key, { name: r.name, category: r.category, detail: r.detail, source: r.source }]));
  const purchases: Purchase[] = receipts.flatMap((r) =>
    r.lines.map((l) => ({ receiptId: r.id, store: r.store, at: r.purchasedAt!, kind: l.kind, text: l.text, key: l.itemKey, priceCents: l.priceCents })),
  );
  const totals: ReceiptTotal[] = receipts.map((r) => ({ id: r.id, store: r.store, storeName: r.storeName, at: r.purchasedAt!, totalCents: r.totalCents, subtotalCents: r.subtotalCents }));
  return { purchases, info, totals };
}

// ---------- spending ----------

export interface Series {
  label: string;
  byMonth: number[];
  total: number;
}

/**
 * Item spend per month by category, or by detail level within one category.
 * Uses each line's printed price; store-wide adjustments (perks, coupons) and tax
 * are left out here, so the store totals are the ones that match the receipts.
 */
export function spendByCategory(purchases: Purchase[], info: Map<string, Info>, months: string[], tz: string, category?: string): Series[] {
  const idx = new Map(months.map((m, i) => [m, i]));
  const by = new Map<string, number[]>();
  for (const p of purchases) {
    if (p.kind !== "item" || p.priceCents == null) continue;
    const i = idx.get(monthOf(p.at, tz));
    if (i == null) continue;
    const inf = info.get(p.key);
    const cat = inf?.category ?? UNSORTED;
    if (category && cat !== category) continue;
    const label = category ? (inf?.detail ?? "Other") : cat;
    const row = by.get(label) ?? months.map(() => 0);
    row[i]! += p.priceCents;
    by.set(label, row);
  }
  return [...by.entries()].map(([label, byMonth]) => ({ label, byMonth, total: byMonth.reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total);
}

/** Receipt totals per month by store (what was actually paid). */
export function spendByStore(totals: ReceiptTotal[], months: string[], tz: string): Series[] {
  const idx = new Map(months.map((m, i) => [m, i]));
  const by = new Map<string, number[]>();
  for (const r of totals) {
    const i = idx.get(monthOf(r.at, tz));
    const c = r.totalCents ?? r.subtotalCents;
    if (i == null || c == null) continue;
    const row = by.get(r.storeName) ?? months.map(() => 0);
    row[i]! += c;
    by.set(r.storeName, row);
  }
  return [...by.entries()].map(([label, byMonth]) => ({ label, byMonth, total: byMonth.reduce((a, b) => a + b, 0) })).sort((a, b) => b.total - a.total);
}

/** One spending flow: printed item spend in the range, by store → category → detail → item. */
export interface FlowRow {
  store: string;
  category: string;
  detail: string;
  item: string;
  cents: number;
}

/**
 * Item spend in the given months, added up per store, category, detail and item
 * (for the Sankey). Same definition as spendByCategory: printed line prices,
 * before tax and store-wide discounts, so category totals match the list view.
 */
export function spendFlows(purchases: Purchase[], info: Map<string, Info>, months: string[], tz: string, storeName: (code: string) => string = (c) => c): FlowRow[] {
  const inRange = new Set(months);
  const by = new Map<string, FlowRow>();
  for (const p of purchases) {
    if (p.kind !== "item" || p.priceCents == null || p.priceCents <= 0) continue;
    if (!inRange.has(monthOf(p.at, tz))) continue;
    const inf = info.get(p.key);
    const row = { store: storeName(p.store), category: inf?.category ?? UNSORTED, detail: inf?.detail ?? "Other", item: inf?.name ?? p.text, cents: 0 };
    const k = [row.store, row.category, row.detail, row.item].join("\u0000");
    const cur = by.get(k) ?? row;
    cur.cents += p.priceCents;
    by.set(k, cur);
  }
  return [...by.values()];
}

export const monthsFor = (now: Date, n: number, tz: string) => lastMonths(now, n, tz);

// ---------- items ----------

export interface ItemRow {
  id: string;
  name: string;
  category: string | null;
  detail: string | null;
  /** "owner" (Cole's), "ai" (a guess) or "none" (not named yet: the printed text). */
  source: string;
  keys: string[];
  texts: string[];
  stores: string[];
  /** Separate orders it was on. */
  orders: number;
  lastAt: Date;
  /** Median printed line price. */
  typicalCents: number | null;
  /** Median days between orders (needs 2+ orders on different days). */
  intervalDays: number | null;
  spentCents: number;
}

const median = (a: number[]) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
};

export const itemIdOf = (p: Pick<Purchase, "text" | "key">, info: Map<string, Info>) => (info.get(p.key)?.name ?? p.text).trim().toLowerCase().replace(/\s+/g, " ");

/** One row per item (same plain name = same item, across stores and printed spellings). */
export function itemStats(purchases: Purchase[], info: Map<string, Info>, tz: string): ItemRow[] {
  const groups = new Map<string, Purchase[]>();
  for (const p of purchases) {
    if (p.kind !== "item") continue;
    const id = itemIdOf(p, info);
    groups.set(id, [...(groups.get(id) ?? []), p]);
  }
  const rank = (s: string) => (s === "owner" ? 2 : s === "ai" ? 1 : 0);
  return [...groups.entries()].map(([id, ps]) => {
    const keys = [...new Set(ps.map((p) => p.key))];
    const best = keys.map((k) => info.get(k)).filter((x): x is Info => !!x).sort((a, b) => rank(b.source) - rank(a.source))[0];
    const days = [...new Set(ps.map((p) => dayOf(p.at, tz)))].sort();
    const gaps = days.slice(1).map((d, i) => Math.round((Date.parse(d) - Date.parse(days[i]!)) / DAY));
    const prices = ps.map((p) => p.priceCents).filter((c): c is number => c != null && c > 0);
    return {
      id,
      name: best?.name ?? ps[ps.length - 1]!.text,
      category: best?.category ?? null,
      detail: best?.detail ?? null,
      source: best?.source ?? "none",
      keys,
      texts: [...new Set(ps.map((p) => p.text))],
      stores: [...new Set(ps.map((p) => p.store))],
      orders: new Set(ps.map((p) => p.receiptId)).size,
      lastAt: ps.reduce((a, p) => (p.at > a ? p.at : a), ps[0]!.at),
      typicalCents: median(prices),
      intervalDays: median(gaps),
      spentCents: ps.reduce((a, p) => a + (p.priceCents ?? 0), 0),
    };
  });
}

// ---------- suggestions ----------

export interface DueItem {
  item: ItemRow;
  daysSince: number;
  /** Negative = overdue by that many days. */
  dueInDays: number;
}

/**
 * Items likely due: bought on 3+ separate days, and it's been about their usual
 * gap since the last time (but not so long that they've probably stopped).
 */
export function dueItems(items: ItemRow[], now: Date): DueItem[] {
  const out: DueItem[] = [];
  for (const it of items) {
    if (it.intervalDays == null || it.intervalDays < 3 || it.orders < 3) continue;
    const daysSince = Math.floor((now.getTime() - it.lastAt.getTime()) / DAY);
    if (daysSince < it.intervalDays * 0.85 || daysSince > it.intervalDays * 3) continue;
    out.push({ item: it, daysSince, dueInDays: it.intervalDays - daysSince });
  }
  return out.sort((a, b) => a.dueInDays / a.item.intervalDays! - b.dueInDays / b.item.intervalDays!);
}

const STOP = new Set(
  "fresh large small medium jumbo boneless skinless chopped diced sliced minced whole organic natural plain pure lb lbs oz ct pk pack bag box can jar bottle of and or the a for with to taste optional extra virgin".split(" "),
);
const sing = (w: string) => (w.length > 3 && w.endsWith("ies") ? w.slice(0, -3) + "y" : w.length > 3 && w.endsWith("oes") ? w.slice(0, -2) : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
export const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(sing);

/** Does a purchased item's plain name cover a recipe's shopping item? ("Sweet onions" covers "Yellow onion".) */
export function covers(purchased: string, recipeItem: string): boolean {
  const r = tokens(recipeItem);
  const p = new Set(tokens(purchased));
  if (!r.length || !p.size) return false;
  if (!p.has(r[r.length - 1]!)) return false; // the head noun must match
  return r.filter((w) => p.has(w)).length / r.length >= 0.5;
}

export interface RecipeForIdeas {
  id: string;
  title: string;
  /** The recipe's shopping line items. */
  items: string[];
}
export interface MealIdea {
  recipeId: string;
  title: string;
  have: string[];
  need: string[];
}

/**
 * Pantry recipes that fit what's usually bought: most of a recipe's shopping
 * items (pantry staples aside) were bought in the last `windowDays`. Only the
 * recipes given are ever returned, so nothing is invented.
 */
export function mealIdeas(recipes: RecipeForIdeas[], items: ItemRow[], now: Date, windowDays = 90, limit = 6): MealIdea[] {
  const since = now.getTime() - windowDays * DAY;
  const bought = items.filter((i) => i.lastAt.getTime() >= since && (i.category == null || FOOD_CATEGORIES.has(i.category))).map((i) => i.name);
  const staples = new Set(DEFAULT_STAPLES.map((s) => s.toLowerCase()));
  const ideas: (MealIdea & { score: number })[] = [];
  for (const r of recipes) {
    const need: string[] = [];
    const have: string[] = [];
    for (const it of [...new Set(r.items.map((x) => x.trim()))]) {
      if (!it || staples.has(it.toLowerCase())) continue;
      (bought.some((b) => covers(b, it)) ? have : need).push(it);
    }
    const total = have.length + need.length;
    if (have.length < 2 || have.length / total < 0.5) continue;
    ideas.push({ recipeId: r.id, title: r.title, have, need, score: have.length / total });
  }
  return ideas
    .sort((a, b) => b.score - a.score || b.have.length - a.have.length)
    .slice(0, limit)
    .map(({ score: _s, ...rest }) => rest);
}

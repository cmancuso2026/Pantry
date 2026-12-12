/**
 * Shopping list: a faithful port of the legacy flipbook's buildList() and its
 * unit helpers (fmtNum, fmtUnit, fmtAmounts). Parity with the original is
 * enforced by tests/shopping-parity.test.ts, which runs the legacy code itself.
 */
import { HOUSEHOLD_GROUPS, type HouseholdItem, type RecipeSnapshot, type StoreCategory } from "./recipe/schema";

export const HOUSEHOLD_ID = "household";
export const HOUSEHOLD_LABEL = "Household restock";

const FRACS: [number, string][] = [
  [0.125, "⅛"], [0.25, "¼"], [0.333, "⅓"], [0.375, "⅜"], [0.5, "½"], [0.625, "⅝"], [0.667, "⅔"], [0.75, "¾"], [0.875, "⅞"],
];

export function fmtNum(n: number): string {
  const whole = Math.floor(n + 1e-6);
  const frac = n - whole;
  if (frac < 0.04) return String(whole);
  for (const [v, s] of FRACS) if (Math.abs(frac - v) < 0.04) return (whole ? whole : "") + s;
  return String(Math.round(n * 10) / 10);
}

const NO_PLURAL = new Set(["tbsp", "tsp", "oz", "whole"]);

export function fmtUnit(u: string, n: number): string {
  if (!u) return "";
  const [first = "", ...rest] = u.split(" ");
  let w = first;
  if (n > 1 && !NO_PLURAL.has(first)) w = first === "leaf" ? "leaves" : first.endsWith("s") ? first : first + "s";
  return " " + [w, ...rest].join(" ");
}

const TSP: Record<string, number> = { tsp: 1, tbsp: 3, cup: 48 };

/** units: { unit: total } ("" = count). Combines plain volume units into one measure. */
export function fmtAmounts(units: Record<string, number>): string {
  const parts: string[] = [];
  const vol = Object.keys(units).filter((u) => u in TSP);
  if (vol.length) {
    const tsp = vol.reduce((s, u) => s + units[u]! * TSP[u]!, 0);
    const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
    const isMult = (n: number, m: number) => near(n / m, Math.round(n / m));
    const spoons = (t: number) => {
      // tbsp (to the half) + leftover tsp
      const tb = Math.floor((t + 0.01) / 1.5) * 0.5;
      const rest = t - tb * 3;
      return (tb ? fmtNum(tb) + " tbsp" : "") + (rest > 0.01 ? (tb ? " + " : "") + fmtNum(rest) + " tsp" : "");
    };
    if ((tsp >= 24 || vol.includes("cup")) && isMult(tsp, 6)) parts.push(fmtNum(tsp / 48) + fmtUnit("cup", tsp / 48));
    else if (tsp >= 48) {
      const c = Math.round((tsp / 48) * 8) / 8;
      parts.push("about " + fmtNum(c) + fmtUnit("cup", c));
    } else if (tsp >= 3) parts.push(spoons(tsp));
    else parts.push(fmtNum(tsp) + " tsp");
  }
  Object.keys(units)
    .filter((u) => !(u in TSP))
    .forEach((u) => parts.push(fmtNum(units[u]!) + fmtUnit(u, units[u]!)));
  return parts.join(" + ");
}

/** Legacy shortTitle: drops " with …" for compact labels. */
export const shortTitle = (t: string) => t.replace(/ with .*/, "");

export interface ListItem {
  cat: string;
  name: string;
  amount: string;
  from: string[];
  key: string;
}
export interface ListCategory {
  k: string;
  label: string;
  items: ListItem[];
}

interface Acc {
  cat: string;
  name: string;
  units: Record<string, number>;
  loose: boolean;
  from: Set<string>;
}

/** Label shown under items Cole added himself (typed, quick-add or Slack). */
export const ADDED_LABEL = "Added";

export interface BuildOptions {
  /** Servings factor per recipe id (default 1). Amounts are qty × factor; unmeasured stays unmeasured. */
  factors?: Record<string, number>;
  /** Items added to the list that aren't from a recipe. section: a store category id or "hh:<group>". */
  extras?: { name: string; section: string; from?: string }[];
}

export function buildList(
  selected: string[],
  recipes: RecipeSnapshot[],
  storeCategories: StoreCategory[],
  household: HouseholdItem[],
  opts: BuildOptions = {},
): ListCategory[] {
  const items = new Map<string, Acc>();
  if (selected.includes(HOUSEHOLD_ID)) {
    household.forEach(({ name, group }) => {
      const key = "hh:" + group + "|" + name;
      if (!items.has(key)) items.set(key, { cat: "hh:" + group, name, units: {}, loose: true, from: new Set([HOUSEHOLD_LABEL]) });
    });
  }
  selected.forEach((id) => {
    const r = recipes.find((x) => x.id === id);
    if (!r) return;
    r.groups.forEach((g) =>
      g.ingredients.forEach((ing) =>
        ing.shopping.forEach(({ storeCategory: cat, item: name, qty, unit }) => {
          const key = cat + "|" + name;
          if (!items.has(key)) items.set(key, { cat, name, units: {}, loose: false, from: new Set() });
          const it = items.get(key)!;
          it.from.add(shortTitle(r.title));
          if (qty !== null) {
            const u = unit ?? "";
            it.units[u] = (it.units[u] || 0) + qty * (opts.factors?.[id] ?? 1);
          } else it.loose = true;
        }),
      ),
    );
  });
  const sections: [string, string][] = [
    ...[...storeCategories].sort((a, b) => a.position - b.position).filter((c) => c.id !== "household").map((c): [string, string] => [c.id, c.label]),
    ...HOUSEHOLD_GROUPS.map((g): [string, string] => ["hh:" + g, g]),
  ];
  // Added items join a recipe line with the same name in the same section (shown as "+ more"),
  // otherwise they're listed on their own. An unknown section falls back to "Other".
  const known = new Set(sections.map(([k]) => k));
  for (const x of opts.extras ?? []) {
    const cat = known.has(x.section) ? x.section : "hh:Other";
    const match = [...items.values()].find((i) => i.cat === cat && i.name.toLowerCase() === x.name.trim().toLowerCase());
    const from = x.from ?? ADDED_LABEL;
    if (match) {
      match.loose = true;
      match.from.add(from);
    } else items.set(cat + "|" + x.name.trim(), { cat, name: x.name.trim(), units: {}, loose: true, from: new Set([from]) });
  }
  return sections
    .map(([k, label]) => ({
      k,
      label,
      items: [...items.values()].filter((i) => i.cat === k).sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter((c) => c.items.length)
    .map((c) => ({
      k: c.k,
      label: c.label,
      items: c.items.map((i) => {
        const a = fmtAmounts(i.units);
        let amount = a ? (i.loose ? a + " + more" : a) : "";
        if (c.k.startsWith("hh:")) amount = "";
        return { cat: i.cat, name: i.name, amount, from: [...i.from], key: c.k + "|" + i.name };
      }),
    }));
}

/** Plain-text (Copy) or Slack-markdown list, skipping crossed-off items. Port of legacy listText(). */
export function listText(
  md: boolean,
  cats: ListCategory[],
  selected: string[],
  recipes: RecipeSnapshot[],
  done: string[],
  opts: { factors?: Record<string, number>; addedCount?: number; groupNames?: string[] } = {},
): string {
  if (!cats.length) return "";
  const names = selected.map((id) => {
    if (id === HOUSEHOLD_ID) return HOUSEHOLD_LABEL;
    const r = recipes.find((x) => x.id === id);
    const f = opts.factors?.[id] ?? 1;
    return shortTitle(r?.title ?? "") + (f !== 1 && r ? ` (${servingsLabel(r.serves, f)})` : "");
  });
  names.push(...(opts.groupNames ?? []));
  if (opts.addedCount) names.push(`${opts.addedCount} added item${opts.addedCount === 1 ? "" : "s"}`);
  let text = (md ? "**Shopping list**: " : "Shopping list: ") + names.join(", ") + "\n";
  cats.forEach((c) => {
    const left = c.items.filter((i) => !done.includes(i.key));
    if (!left.length) return;
    text +=
      "\n" +
      (md ? "**" + c.label + "**" : c.label.toUpperCase()) +
      "\n" +
      left.map((i) => "- " + i.name + (i.amount ? " (" + i.amount + ")" : "")).join("\n") +
      "\n";
  });
  return text;
}

/**
 * Splits a built list into what to show and the pantry staples left off it.
 * Sections that only held staples disappear.
 */
export function splitStaples(cats: ListCategory[], staples: string[], keepFrom: string[] = [ADDED_LABEL]): { cats: ListCategory[]; hidden: ListItem[] } {
  const set = new Set(staples);
  // Anything Cole put on the list himself (typed, or from a shopping group) stays.
  const keep = new Set(keepFrom);
  const hidden: ListItem[] = [];
  const shown: ListCategory[] = [];
  for (const c of cats) {
    const items = c.items.filter((i) => {
      const staple = set.has(i.name.trim().toLowerCase()) && !i.from.some((f) => keep.has(f));
      if (staple) hidden.push(i);
      return !staple;
    });
    if (items.length) shown.push({ ...c, items });
  }
  return { cats: shown, hidden };
}

/** Legacy guessGroup for new household items with "Auto category". */
export function guessGroup(name: string): HouseholdItem["group"] {
  const n = name.toLowerCase();
  if (/diaper|wipe|baby|formula|distilled|pacifier|bottle/.test(n)) return "Baby";
  if (/dog|cat|pet|litter|treat|kibble/.test(n)) return "Pet";
  if (/toilet|paper|tissue|napkin|towel/.test(n)) return "Paper Goods";
  if (/detergent|soap|clean|bleach|sponge|trash|dishwasher|wipes/.test(n)) return "Cleaning";
  return "Other";
}

export function groupItems(items: HouseholdItem[]): [string, string[]][] {
  return HOUSEHOLD_GROUPS.map((g): [string, string[]] => [g, items.filter((x) => x.group === g).map((x) => x.name)]).filter(
    ([, l]) => l.length,
  );
}

/** The recipe's serving count when it's a single number ("4"); null for ranges ("3–4") or none. */
export function servesNumber(serves: string | null | undefined): number | null {
  const m = serves?.trim().match(/^(\d+(?:\.\d+)?)$/);
  const n = m ? Number(m[1]) : NaN;
  return n > 0 ? n : null;
}

/** Multipliers offered when a recipe has no single serving number. */
export const MULTIPLIERS = [0.5, 1, 1.5, 2, 3];

/** "serves 8" for numeric recipes, "2×" otherwise. */
export function servingsLabel(serves: string | null | undefined, factor: number): string {
  const n = servesNumber(serves);
  if (n) return `serves ${fmtNum(n * factor)}`;
  const range = serves?.trim().match(/^(\d+(?:\.\d+)?)\s*[–-]\s*(\d+(?:\.\d+)?)$/);
  if (range) return `serves ${fmtNum(Number(range[1]) * factor)}–${fmtNum(Number(range[2]) * factor)}`;
  return `${fmtNum(factor)}×`;
}

/** Steps for recipes without a single serving number (a range like "3–4", or none). */
const FACTOR_STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/**
 * The servings − / + buttons: one serving at a time when the recipe states a single
 * number, otherwise through FACTOR_STEPS. Returns null when there is no further step.
 */
export function stepFactor(serves: string | null | undefined, factor: number, dir: 1 | -1): number | null {
  const n = servesNumber(serves);
  if (n) {
    const next = Math.round(n * factor) + dir;
    return next < 1 || next > n * 20 ? null : next / n;
  }
  const next = dir > 0 ? FACTOR_STEPS.find((f) => f > factor + 1e-9) : [...FACTOR_STEPS].reverse().find((f) => f < factor - 1e-9);
  return next ?? null;
}

/**
 * Section for a new added item: the catalog's own entry, else the store section the same
 * item name has in any recipe, else the legacy household keyword rules, else "Other".
 */
export function guessSection(
  name: string,
  catalog: { key: string; section: string }[],
  recipes: RecipeSnapshot[],
): string {
  const key = name.trim().toLowerCase();
  const own = catalog.find((c) => c.key === key);
  if (own) return own.section;
  const counts = new Map<string, number>();
  for (const r of recipes)
    for (const g of r.groups)
      for (const i of g.ingredients)
        for (const l of i.shopping) if (l.item.trim().toLowerCase() === key) counts.set(l.storeCategory, (counts.get(l.storeCategory) ?? 0) + 1);
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (best) return best[0];
  return "hh:" + guessGroup(name);
}

/** All sections an added item can go in: store categories (store-walk order) then household groups. */
export function sectionOptions(storeCategories: StoreCategory[]): { id: string; label: string }[] {
  return [
    ...[...storeCategories].sort((a, b) => a.position - b.position).filter((c) => c.id !== "household").map((c) => ({ id: c.id, label: c.label })),
    ...HOUSEHOLD_GROUPS.map((g) => ({ id: "hh:" + g, label: g })),
  ];
}

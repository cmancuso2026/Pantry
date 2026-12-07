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

export function buildList(
  selected: string[],
  recipes: RecipeSnapshot[],
  storeCategories: StoreCategory[],
  household: HouseholdItem[],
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
            it.units[u] = (it.units[u] || 0) + qty;
          } else it.loose = true;
        }),
      ),
    );
  });
  const sections: [string, string][] = [
    ...[...storeCategories].sort((a, b) => a.position - b.position).filter((c) => c.id !== "household").map((c): [string, string] => [c.id, c.label]),
    ...HOUSEHOLD_GROUPS.map((g): [string, string] => ["hh:" + g, g]),
  ];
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
): string {
  if (!cats.length) return "";
  const names = selected.map((id) =>
    id === HOUSEHOLD_ID ? HOUSEHOLD_LABEL : shortTitle(recipes.find((r) => r.id === id)?.title ?? ""),
  );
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

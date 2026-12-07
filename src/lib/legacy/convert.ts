/**
 * Pure, lossless mapping between the legacy flipbook's recipe shape and the
 * RecipeSnapshot shape (SPEC §4/§5). No content is altered: strings are copied
 * as-is; only `amount` is split into qty + unit, and `serves` is stored as a string.
 */
import type { Ingredient, RecipeSnapshot, ShoppingLine, Step } from "../recipe/schema";

type ShopTriple = [string, string, string];
type LegacyIngredient = string | unknown[];
type LegacyStepBody = string | { sub: string; text: string };
type LegacyStep = LegacyStepBody | [LegacyStepBody, string];

export interface LegacyRecipeLike {
  id: string;
  icon: string;
  title: string;
  desc: string;
  serves: number | string | null;
  time: string | null;
  extra?: string;
  groups: [string, LegacyIngredient[]][];
  steps: LegacyStep[];
  notes: string[];
  source: string;
}

/** "0.5 tsp" → {0.5, "tsp"}; "3 cup cooked" → {3, "cup cooked"}; "3" → {3, null}; "" → {null, null}. */
export function parseAmount(amount: string | undefined | null): { qty: number | null; unit: string | null } {
  const s = String(amount ?? "");
  // Same pattern the legacy buildList() uses to read amounts.
  const m = s.match(/^([\d.]+)\s*(.*)$/);
  if (!m) {
    if (s.trim() !== "") throw new Error(`Unparseable legacy amount: ${JSON.stringify(s)}`);
    return { qty: null, unit: null };
  }
  const qty = parseFloat(m[1]!);
  if (!Number.isFinite(qty)) throw new Error(`Unparseable legacy amount: ${JSON.stringify(s)}`);
  const unit = (m[2] ?? "").trim();
  return { qty, unit: unit === "" ? null : unit };
}

/** Inverse of parseAmount, in the legacy "<number> <unit>" format. */
export function formatAmount(qty: number | null, unit: string | null): string {
  if (qty === null) return unit ?? "";
  return unit ? `${qty} ${unit}` : String(qty);
}

function toLine([storeCategory, item, amount]: ShopTriple): ShoppingLine {
  return { storeCategory, item, ...parseAmount(amount) };
}

function ingredientFromLegacy(el: LegacyIngredient): Ingredient {
  if (typeof el === "string") return { displayText: el, shopping: [] };
  const [displayText, second, item, amount] = el as [string, unknown, string?, string?];
  if (el.length < 2 || second === "skip") return { displayText, shopping: [] };
  if (Array.isArray(second)) return { displayText, shopping: (second as ShopTriple[]).map(toLine) };
  return { displayText, shopping: [toLine([second as string, item as string, amount ?? ""])] };
}

function stepFromLegacy(s: LegacyStep): Step {
  let body: LegacyStepBody;
  let timer: string | null = null;
  if (Array.isArray(s)) {
    body = s[0];
    timer = s[1];
  } else body = s;
  if (typeof body === "string") return { subtitle: null, text: body, timer };
  return { subtitle: body.sub ?? null, text: body.text, timer };
}

export function legacyToSnapshot(r: LegacyRecipeLike, categoryId: string, position: number): RecipeSnapshot {
  return {
    id: r.id,
    title: r.title,
    description: r.desc,
    icon: r.icon,
    categoryId,
    serves: r.serves === null || r.serves === undefined ? null : String(r.serves),
    time: r.time ?? null,
    extra: r.extra ?? null,
    notes: [...r.notes],
    sourceLabel: r.source,
    sourceUrl: null,
    status: "Published",
    position,
    groups: r.groups.map(([name, items]) => ({ name, ingredients: items.map(ingredientFromLegacy) })),
    steps: r.steps.map(stepFromLegacy),
  };
}

/**
 * Rebuilds the legacy-shaped object (used by the round-trip test and the
 * static-HTML export). `serves` comes back as a string; amounts are
 * re-formatted from qty/unit.
 */
export function snapshotToLegacy(s: RecipeSnapshot): LegacyRecipeLike {
  const out: LegacyRecipeLike = {
    id: s.id,
    icon: s.icon,
    title: s.title,
    desc: s.description,
    serves: s.serves,
    time: s.time,
    groups: s.groups.map((g) => [
      g.name,
      g.ingredients.map((ing): LegacyIngredient => {
        if (ing.shopping.length === 0) return [ing.displayText, "skip"];
        if (ing.shopping.length === 1) {
          const l = ing.shopping[0]!;
          return [ing.displayText, l.storeCategory, l.item, formatAmount(l.qty, l.unit)];
        }
        return [ing.displayText, ing.shopping.map((l) => [l.storeCategory, l.item, formatAmount(l.qty, l.unit)])];
      }),
    ]),
    steps: s.steps.map((st): LegacyStep => {
      const body: LegacyStepBody = st.subtitle ? { sub: st.subtitle, text: st.text } : st.text;
      return st.timer ? [body, st.timer] : body;
    }),
    notes: [...s.notes],
    source: s.sourceLabel,
  };
  if (s.extra !== null) out.extra = s.extra;
  return out;
}

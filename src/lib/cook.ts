/**
 * Cook-mode helper: which ingredient lines a step seems to mention, so the
 * drawer can list them first. A display hint only; the recipe isn't changed.
 */
import type { RecipeSnapshot } from "./recipe/schema";

const core = (item: string) =>
  item
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function mentionedIn(step: { text: string; subtitle: string | null }, r: RecipeSnapshot): Set<string> {
  const text = ` ${core(`${step.subtitle ?? ""} ${step.text}`)} `;
  const out = new Set<string>();
  r.groups.forEach((g, gi) =>
    g.ingredients.forEach((ing, ii) => {
      const names = ing.shopping.map((l) => core(l.item)).filter(Boolean);
      const hit = names.some((n) => {
        if (text.includes(` ${n} `)) return true;
        const last = n.split(" ").at(-1) ?? "";
        return last.length >= 4 && new RegExp(`\\b${last}s?\\b`).test(text);
      });
      if (hit) out.add(`${gi}-${ii}`);
    }),
  );
  return out;
}

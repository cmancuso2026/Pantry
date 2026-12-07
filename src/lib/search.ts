/** Port of the legacy searchRecipes(): title, description, source, ingredients, notes, steps. */
import type { RecipeSnapshot } from "./recipe/schema";

export interface SearchHit {
  i: number;
  r: RecipeSnapshot;
  score: number;
  ingHits: string[];
}

export function searchRecipes(recipes: RecipeSnapshot[], q: string): SearchHit[] {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return recipes
    .map((r, i): SearchHit | null => {
      const ings = r.groups.flatMap((g) => g.ingredients.map((x) => x.displayText));
      const hay = [r.title, r.description, r.sourceLabel, ...ings, ...r.notes, ...r.steps.map((s) => s.text)].join(" \n ").toLowerCase();
      if (!terms.every((t) => hay.includes(t))) return null;
      const titleHit = terms.some((t) => r.title.toLowerCase().includes(t));
      const ingHits = ings.filter((x) => terms.some((t) => x.toLowerCase().includes(t)));
      return { i, r, score: (titleHit ? 10 : 0) + ingHits.length, ingHits };
    })
    .filter((h): h is SearchHit => h !== null)
    .sort((a, b) => b.score - a.score);
}

/** Splits text into plain/marked segments for highlighting (no HTML strings). */
export function highlightParts(text: string, q: string): { text: string; mark: boolean }[] {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [{ text, mark: false }];
  const re = new RegExp("(" + terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "ig");
  return text
    .split(re)
    .filter((s) => s !== "")
    .map((s) => ({ text: s, mark: terms.includes(s.toLowerCase()) }));
}

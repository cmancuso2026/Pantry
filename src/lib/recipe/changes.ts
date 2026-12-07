/** Plain-language list of what changed between two versions of a recipe (history screen). */
import type { RecipeSnapshot } from "./schema";

const FIELDS: [keyof RecipeSnapshot, string][] = [
  ["title", "Title"],
  ["description", "Description"],
  ["serves", "Serves"],
  ["time", "Time"],
  ["extra", "Extra"],
  ["sourceLabel", "Source"],
  ["sourceUrl", "Source link"],
  ["categoryId", "Category"],
  ["icon", "Icon"],
  ["status", "Status"],
];

const show = (v: unknown) => (v === null || v === "" ? "(blank)" : `“${String(v)}”`);

export function summarizeChanges(prev: RecipeSnapshot, cur: RecipeSnapshot): string[] {
  const out: string[] = [];
  for (const [k, label] of FIELDS) if (prev[k] !== cur[k]) out.push(`${label}: ${show(prev[k])} → ${show(cur[k])}`);

  const ings = (r: RecipeSnapshot) => r.groups.flatMap((g) => g.ingredients.map((i) => i.displayText));
  const before = ings(prev);
  const after = ings(cur);
  const removed = before.filter((x) => !after.includes(x));
  const added = after.filter((x) => !before.includes(x));
  removed.forEach((x) => out.push(`Removed ingredient ${show(x)}`));
  added.forEach((x) => out.push(`Added ingredient ${show(x)}`));
  const names = (r: RecipeSnapshot) => r.groups.map((g) => g.name).join(" | ");
  if (names(prev) !== names(cur)) out.push(`Ingredient groups: ${names(prev) || "(none)"} → ${names(cur) || "(none)"}`);
  if (!removed.length && !added.length && before.join("\n") !== after.join("\n")) out.push("Reordered ingredients");
  const shop = (r: RecipeSnapshot) => JSON.stringify(r.groups.map((g) => g.ingredients.map((i) => i.shopping)));
  if (shop(prev) !== shop(cur)) out.push("Changed shopping-list lines");

  const steps = (r: RecipeSnapshot) => r.steps.map((s) => JSON.stringify(s));
  const sb = steps(prev);
  const sa = steps(cur);
  if (sb.length !== sa.length) out.push(`Steps: ${sb.length} → ${sa.length}`);
  const changedSteps = sa.map((s, i) => (sb[i] !== undefined && sb[i] !== s ? i + 1 : 0)).filter(Boolean);
  if (changedSteps.length) out.push(`Changed step${changedSteps.length > 1 ? "s" : ""} ${changedSteps.join(", ")}`);
  if (JSON.stringify(prev.notes) !== JSON.stringify(cur.notes)) out.push("Changed notes");
  return out;
}

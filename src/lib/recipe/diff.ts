/**
 * Field-level diff between two versions of a recipe (SPEC §7: suggested edits).
 * Lines are aligned with an LCS; an adjacent removed+added pair is shown as "changed".
 */
import type { DraftRecipe } from "./draft";

export type LineStatus = "same" | "added" | "removed" | "changed";
export interface LineDiff {
  status: LineStatus;
  before?: string;
  after?: string;
}
export interface FieldDiff {
  key: string;
  label: string;
  before: string;
  after: string;
}
export interface GroupDiff {
  status: "same" | "added" | "removed" | "changed";
  nameBefore?: string;
  nameAfter?: string;
  lines: LineDiff[];
}
export interface RecipeDiff {
  fields: FieldDiff[];
  groups: GroupDiff[];
  steps: LineDiff[];
  notes: LineDiff[];
  shoppingChanged: boolean;
  changed: boolean;
}

export function diffLines(a: string[], b: string[]): LineDiff[] {
  const n = a.length;
  const m = b.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i]![j] = a[i] === b[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!);
  const raw: LineDiff[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      raw.push({ status: "same", before: a[i], after: b[j] });
      i++;
      j++;
    } else if (L[i + 1]![j]! >= L[i]![j + 1]!) raw.push({ status: "removed", before: a[i++] });
    else raw.push({ status: "added", after: b[j++] });
  }
  while (i < n) raw.push({ status: "removed", before: a[i++] });
  while (j < m) raw.push({ status: "added", after: b[j++] });
  // Pair runs of removed followed by added into "changed".
  const out: LineDiff[] = [];
  for (let k = 0; k < raw.length; ) {
    if (raw[k]!.status !== "removed") {
      out.push(raw[k++]!);
      continue;
    }
    const rem: LineDiff[] = [];
    while (k < raw.length && raw[k]!.status === "removed") rem.push(raw[k++]!);
    const add: LineDiff[] = [];
    while (k < raw.length && raw[k]!.status === "added") add.push(raw[k++]!);
    const pairs = Math.min(rem.length, add.length);
    for (let p = 0; p < pairs; p++) out.push({ status: "changed", before: rem[p]!.before, after: add[p]!.after });
    rem.slice(pairs).forEach((r) => out.push(r));
    add.slice(pairs).forEach((x) => out.push(x));
  }
  return out;
}

const FIELDS: [keyof DraftRecipe, string][] = [
  ["title", "Title"],
  ["description", "Description"],
  ["serves", "Serves"],
  ["time", "Time"],
  ["extra", "Extra"],
  ["sourceLabel", "Source"],
  ["sourceUrl", "Source link"],
  ["categoryId", "Category"],
  ["icon", "Icon"],
];
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const stepText = (s: DraftRecipe["steps"][number]) => [s.subtitle ? `${s.subtitle}: ` : "", s.text, s.timer ? ` [${s.timer}]` : ""].join("");

export function diffRecipes(before: DraftRecipe, after: DraftRecipe): RecipeDiff {
  const fields = FIELDS.filter(([k]) => str(before[k]).trim() !== str(after[k]).trim()).map(([key, label]) => ({ key, label, before: str(before[key]), after: str(after[key]) }));

  // Align groups by name, then by position for the rest.
  const groups: GroupDiff[] = [];
  const usedAfter = new Set<number>();
  const matchFor = (gi: number) => {
    const name = before.groups[gi]!.name.trim().toLowerCase();
    const byName = after.groups.findIndex((g, i) => !usedAfter.has(i) && g.name.trim().toLowerCase() === name);
    if (byName >= 0) return byName;
    return gi < after.groups.length && !usedAfter.has(gi) && !before.groups.some((b) => b.name.trim().toLowerCase() === after.groups[gi]!.name.trim().toLowerCase()) ? gi : -1;
  };
  const pairs: [number, number][] = [];
  before.groups.forEach((_, gi) => {
    const ai = matchFor(gi);
    if (ai >= 0) usedAfter.add(ai);
    pairs.push([gi, ai]);
  });
  for (const [gi, ai] of pairs) {
    const b = before.groups[gi]!;
    if (ai < 0) {
      groups.push({ status: "removed", nameBefore: b.name, lines: b.ingredients.map((i) => ({ status: "removed", before: i.displayText })) });
      continue;
    }
    const a = after.groups[ai]!;
    const lines = diffLines(
      b.ingredients.map((i) => i.displayText),
      a.ingredients.map((i) => i.displayText),
    );
    const renamed = b.name !== a.name;
    groups.push({ status: renamed || lines.some((l) => l.status !== "same") ? "changed" : "same", nameBefore: b.name, nameAfter: a.name, lines });
  }
  after.groups.forEach((a, ai) => {
    if (!usedAfter.has(ai)) groups.push({ status: "added", nameAfter: a.name, lines: a.ingredients.map((i) => ({ status: "added", after: i.displayText })) });
  });

  const steps = diffLines(before.steps.map(stepText), after.steps.map(stepText));
  const notes = diffLines(before.notes, after.notes);
  const shop = (r: DraftRecipe) => JSON.stringify(r.groups.flatMap((g) => g.ingredients.map((i) => i.shopping)));
  const shoppingChanged = shop(before) !== shop(after);
  const changed = fields.length > 0 || groups.some((g) => g.status !== "same") || steps.some((s) => s.status !== "same") || notes.some((s) => s.status !== "same") || shoppingChanged;
  return { fields, groups, steps, notes, shoppingChanged, changed };
}

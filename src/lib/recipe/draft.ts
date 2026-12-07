/**
 * Drafts: what extraction produces and the review screen edits. Same shape as a
 * RecipeSnapshot but may be incomplete; `flags` carry provenance/confidence per
 * field path, and "not in source" markers.
 */
import { z } from "zod";
import { RecipeSnapshotSchema, type RecipeSnapshot } from "./schema";

export const ProvenanceSchema = z.enum(["verbatim", "normalized", "inferred"]);
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const FlagSchema = z.object({
  p: ProvenanceSchema.optional(),
  c: z.number().min(0).max(1).optional(),
  missing: z.string().max(300).optional(),
  /** The reviewer edited the field or confirmed it ("Looks right"). */
  reviewed: z.boolean().optional(),
});
export type Flag = z.infer<typeof FlagSchema>;

const s = z.string().max(5000);
export const DraftRecipeSchema = z.object({
  title: s,
  description: s,
  icon: s,
  categoryId: s,
  serves: s.nullable(),
  time: s.nullable(),
  extra: s.nullable(),
  notes: z.array(s).max(100),
  sourceLabel: s,
  sourceUrl: z.string().max(2000).nullable(),
  groups: z
    .array(
      z.object({
        name: s,
        ingredients: z
          .array(
            z.object({
              displayText: s,
              shopping: z
                .array(z.object({ storeCategory: s, item: s, qty: z.number().finite().nullable(), unit: s.nullable() }))
                .max(10),
            }),
          )
          .max(200),
      }),
    )
    .max(50),
  steps: z.array(z.object({ subtitle: s.nullable(), text: s, timer: s.nullable() })).max(200),
});
export type DraftRecipe = z.infer<typeof DraftRecipeSchema>;

export const DraftSchema = z.object({
  recipe: DraftRecipeSchema,
  flags: z.record(FlagSchema),
  /** "Not in source" items whose path doesn't map to a field (e.g. a whole missing section). */
  missingOther: z.array(z.object({ path: z.string(), label: z.string() })).default([]),
  groupingInferred: z.boolean().default(false),
  unreadable: z.array(z.object({ text: z.string(), where: z.string() })).default([]),
});
export type Draft = z.infer<typeof DraftSchema>;

export const LOW_CONFIDENCE = 0.7;
/** A flag that needs the reviewer's eye: inferred, low confidence, or not in the source. */
export const needsReview = (f: Flag | undefined) => !!f && (f.p === "inferred" || (f.c !== undefined && f.c < LOW_CONFIDENCE) || !!f.missing);
/** Still highlighted on the review screen: needs review and not yet looked at. */
export const openFlag = (f: Flag | undefined) => needsReview(f) && !f?.reviewed;

/**
 * Re-keys flags after a list edit so they stay attached to the same row.
 * `prefix` is the list path (e.g. "steps" or "groups.0.ingredients"); `map`
 * gives each old index its new index, or null if the row was removed.
 */
export function remapFlags(flags: Record<string, Flag>, prefix: string, map: (oldIndex: number) => number | null): Record<string, Flag> {
  const out: Record<string, Flag> = {};
  const head = `${prefix}.`;
  for (const [k, f] of Object.entries(flags)) {
    if (!k.startsWith(head)) {
      out[k] = f;
      continue;
    }
    const rest = k.slice(head.length);
    const m = /^(\d+)(.*)$/.exec(rest);
    if (!m) {
      out[k] = f;
      continue;
    }
    const to = map(Number(m[1]));
    if (to !== null) out[`${head}${to}${m[2]}`] = f;
  }
  return out;
}
export const removeAt = (i: number) => (j: number) => (j === i ? null : j > i ? j - 1 : j);
export const insertAt = (i: number) => (j: number) => (j >= i ? j + 1 : j);
export const swap = (a: number, b: number) => (j: number) => (j === a ? b : j === b ? a : j);

export function emptyDraftRecipe(defaults: { categoryId: string; icon: string }): DraftRecipe {
  return {
    title: "",
    description: "",
    icon: defaults.icon,
    categoryId: defaults.categoryId,
    serves: null,
    time: null,
    extra: null,
    notes: [],
    sourceLabel: "",
    sourceUrl: null,
    groups: [{ name: "Ingredients", ingredients: [] }],
    steps: [],
  };
}

export const slugify = (title: string) =>
  title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "") || "recipe";

const blankToNull = (v: string | null) => (v === null || v.trim() === "" ? null : v.trim());

/**
 * Turns a reviewed draft into a publishable snapshot, or returns the problems a
 * person must fix. Values are trimmed only; nothing is rewritten.
 */
export function draftToSnapshot(
  d: DraftRecipe,
  opts: { id: string; position: number; status: RecipeSnapshot["status"] },
): { ok: true; snapshot: RecipeSnapshot } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  if (!d.title.trim()) problems.push("Add a title.");
  if (!d.sourceLabel.trim()) problems.push("Add a source (for example “Grandma's card” or the cookbook name).");
  const groups = d.groups
    .map((g) => ({
      name: g.name.trim(),
      ingredients: g.ingredients
        .filter((i) => i.displayText.trim())
        .map((i) => ({
          displayText: i.displayText.trim(),
          shopping: i.shopping
            .filter((l) => l.item.trim())
            .map((l) => ({ storeCategory: l.storeCategory, item: l.item.trim(), qty: l.qty, unit: blankToNull(l.unit) })),
        })),
    }))
    .filter((g) => g.ingredients.length);
  if (!groups.length) problems.push("Add at least one ingredient.");
  if (groups.some((g) => !g.name)) problems.push("Every ingredient group needs a name.");
  const steps = d.steps.filter((st) => st.text.trim()).map((st) => ({ subtitle: blankToNull(st.subtitle), text: st.text.trim(), timer: blankToNull(st.timer) }));
  if (!steps.length) problems.push("Add at least one step.");
  if (problems.length) return { ok: false, problems };
  const parsed = RecipeSnapshotSchema.safeParse({
    id: opts.id,
    title: d.title.trim(),
    description: d.description.trim(),
    icon: d.icon,
    categoryId: d.categoryId,
    serves: blankToNull(d.serves),
    time: blankToNull(d.time),
    extra: blankToNull(d.extra),
    notes: d.notes.map((n) => n.trim()).filter(Boolean),
    sourceLabel: d.sourceLabel.trim(),
    sourceUrl: blankToNull(d.sourceUrl),
    status: opts.status,
    position: opts.position,
    groups,
    steps,
  });
  if (!parsed.success) return { ok: false, problems: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) };
  return { ok: true, snapshot: parsed.data };
}

export function snapshotToDraft(s: RecipeSnapshot): DraftRecipe {
  return {
    title: s.title,
    description: s.description,
    icon: s.icon,
    categoryId: s.categoryId,
    serves: s.serves,
    time: s.time,
    extra: s.extra,
    notes: [...s.notes],
    sourceLabel: s.sourceLabel,
    sourceUrl: s.sourceUrl,
    groups: s.groups.map((g) => ({ name: g.name, ingredients: g.ingredients.map((i) => ({ displayText: i.displayText, shopping: i.shopping.map((l) => ({ ...l })) })) })),
    steps: s.steps.map((st) => ({ ...st })),
  };
}

/**
 * Saved views (SPEC §8): layout + filters + sort + display options + light accent.
 * Pure functions so the same filtering runs on the server and in tests.
 */
import { z } from "zod";
import type { RecipeSnapshot } from "./recipe/schema";
import { maxMinutes } from "./time";

export const LAYOUTS = ["flip", "cook", "gallery", "list", "print"] as const;
export type Layout = (typeof LAYOUTS)[number];
export const LAYOUT_LABELS: Record<Layout, string> = { flip: "Flip card", cook: "Cook mode", gallery: "Gallery", list: "Compact list", print: "Print cards" };

export const ViewFilterSchema = z.object({
  categories: z.array(z.string().max(60)).max(50).default([]),
  tags: z.array(z.string().max(60)).max(50).default([]),
  maxMinutes: z.number().int().positive().max(100_000).nullable().default(null),
  source: z.string().max(100).default(""),
  ingredient: z.string().max(100).default(""),
});
export type ViewFilter = z.infer<typeof ViewFilterSchema>;

export const ViewOptionsSchema = z.object({
  showNotes: z.boolean().default(true),
  showSource: z.boolean().default(true),
  showShopping: z.boolean().default(true),
});
export type ViewOptions = z.infer<typeof ViewOptionsSchema>;

export const SORTS = ["collection", "title", "time", "newest"] as const;
export const SORT_LABELS: Record<(typeof SORTS)[number], string> = { collection: "Collection order", title: "Title A–Z", time: "Quickest first", newest: "Recently added" };

/** Light palette only (SPEC §8). `deep` is used for text and passes 4.5:1 on --paper. */
export const ACCENTS = {
  rust: { label: "Rust", accent: "#B5603F", deep: "#8E4528", tint: "#F7E6DA" },
  sage: { label: "Sage", accent: "#5E7F5A", deep: "#3F5E3C", tint: "#E6EFE3" },
  sky: { label: "Sky", accent: "#4F7896", deep: "#335A78", tint: "#E2ECF3" },
  plum: { label: "Plum", accent: "#8A5A83", deep: "#6A3F64", tint: "#F1E5EF" },
  honey: { label: "Honey", accent: "#A0701C", deep: "#7A5410", tint: "#F6EBD3" },
  rose: { label: "Rose", accent: "#B0566A", deep: "#8C3D50", tint: "#F7E3E7" },
} as const;
export type AccentKey = keyof typeof ACCENTS;
export const accentStyle = (key: string | null | undefined): Record<string, string> | undefined => {
  const a = key && key in ACCENTS ? ACCENTS[key as AccentKey] : null;
  return a ? { "--accent": a.accent, "--accent-deep": a.deep, "--tint": a.tint } : undefined;
};

export const ViewInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and dashes"),
  layout: z.enum(LAYOUTS),
  filter: ViewFilterSchema,
  sort: z.enum(SORTS).default("collection"),
  options: ViewOptionsSchema,
  accent: z.enum(Object.keys(ACCENTS) as [AccentKey, ...AccentKey[]]).nullable().default(null),
  isDefault: z.boolean().default(false),
});
export type ViewInput = z.infer<typeof ViewInputSchema>;
export interface ViewConfig extends ViewInput {
  id: string;
  position: number;
}

export const emptyView = (): ViewInput => ({
  name: "",
  slug: "",
  layout: "flip",
  filter: ViewFilterSchema.parse({}),
  sort: "collection",
  options: ViewOptionsSchema.parse({}),
  accent: null,
  isDefault: false,
});

const has = (hay: string, needle: string) => hay.toLowerCase().includes(needle.trim().toLowerCase());

export function matchesFilter(r: RecipeSnapshot, tags: string[], f: ViewFilter): boolean {
  if (f.categories.length && !f.categories.includes(r.categoryId)) return false;
  if (f.tags.length && !f.tags.some((t) => tags.includes(t))) return false;
  if (f.maxMinutes !== null) {
    const m = maxMinutes(r.time);
    if (m === null || m > f.maxMinutes) return false; // unknown time doesn't match a time limit
  }
  if (f.source.trim() && !has(r.sourceLabel, f.source)) return false;
  if (f.ingredient.trim() && !r.groups.some((g) => g.ingredients.some((i) => has(i.displayText, f.ingredient) || i.shopping.some((l) => has(l.item, f.ingredient))))) return false;
  return true;
}

/** Recipes arrive in collection order (category, then position). */
export function applyView(recipes: RecipeSnapshot[], recipeTags: Record<string, string[]>, v: Pick<ViewInput, "filter" | "sort">): RecipeSnapshot[] {
  const list = recipes.filter((r) => matchesFilter(r, recipeTags[r.id] ?? [], v.filter));
  if (v.sort === "title") return [...list].sort((a, b) => a.title.localeCompare(b.title));
  if (v.sort === "newest") return [...list].sort((a, b) => b.position - a.position);
  if (v.sort === "time")
    return [...list].sort((a, b) => (maxMinutes(a.time) ?? Infinity) - (maxMinutes(b.time) ?? Infinity) || a.title.localeCompare(b.title));
  return list;
}

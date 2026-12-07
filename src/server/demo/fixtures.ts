/**
 * Demo submissions (SPEC §10), built only from the real seed recipes, copied
 * exactly. Nothing is invented: every case is either a verbatim copy, the same
 * text presented as typed/handwritten/imported, a copy with whole fields
 * removed, or an edit that changes one field to a value derived from the
 * recipe itself. Demo-only; never written to production.
 */
import type { Prisma } from "@prisma/client";
import { snapshotToDraft, type Draft, type DraftRecipe, type Flag } from "../../lib/recipe/draft";
import type { RecipeSnapshot } from "../../lib/recipe/schema";
import { shortTitle } from "../../lib/shopping";

/** Taken out of the demo's published collection; they arrive as new submissions instead. */
export const HELD_OUT = { typed: "korean-beef", card: "chicken-potatoes", url: "arroz-con-pollo" } as const;
export const DUPLICATE_OF = "salmon-teriyaki";
export const INCOMPLETE_FROM = "meatballs";
export const TITLE_EDIT_OF = "trout";
export const NOTE_EDIT_OF = "burgers";
export const DEMO_URL = "https://example.com/demo/arroz-con-pollo";
export const CARD_FILE = "chicken-potatoes-card.jpg";

/** The recipe as someone might type it into the text box. Same words, same order. */
export function recipeAsText(r: DraftRecipe): string {
  const out: string[] = [r.title];
  if (r.description) out.push(r.description);
  const meta = [r.serves && `Serves ${r.serves}`, r.time, r.extra].filter(Boolean);
  if (meta.length) out.push(meta.join(" · "));
  out.push("");
  for (const g of r.groups) {
    if (g.name) out.push(`${g.name}:`);
    for (const i of g.ingredients) out.push(`- ${i.displayText}`);
    out.push("");
  }
  r.steps.forEach((s, i) => out.push(`${i + 1}. ${s.subtitle ? `${s.subtitle}: ` : ""}${s.text}${s.timer ? ` (${s.timer})` : ""}`));
  if (r.notes.length) {
    out.push("", "Notes:");
    for (const n of r.notes) out.push(`- ${n}`);
  }
  if (r.sourceLabel) out.push("", `From: ${r.sourceLabel}`);
  return out.join("\n").trim();
}

const draft = (recipe: DraftRecipe, extra: Partial<Draft> = {}): Draft => ({ recipe, flags: {}, missingOther: [], groupingInferred: false, unreadable: [], ...extra });
/** Transcribed as written: every field verbatim and confident. */
const confident = (r: DraftRecipe): Record<string, Flag> => {
  const f: Record<string, Flag> = {};
  for (const k of ["title", "description", "serves", "time", "extra", "sourceLabel"] as const) if (r[k] !== null) f[k] = { p: "verbatim", c: 0.97 };
  r.groups.forEach((g, gi) => {
    f[`groups.${gi}.name`] = { p: "verbatim", c: 0.95 };
    g.ingredients.forEach((_, ii) => {
      f[`groups.${gi}.ingredients.${ii}.displayText`] = { p: "verbatim", c: 0.97 };
      f[`groups.${gi}.ingredients.${ii}.shopping`] = { p: "inferred", c: 0.9, reviewed: true };
    });
  });
  r.steps.forEach((_, si) => (f[`steps.${si}.text`] = { p: "verbatim", c: 0.96 }));
  f.categoryId = { p: "inferred", c: 0.9, reviewed: true };
  f.icon = { p: "inferred", c: 0.9, reviewed: true };
  return f;
};

const extractionDone = (engine: string) => ({ status: "done", engine, model: "demo-fixture", attempts: 1, latencyMs: 0, inputTokens: 0, outputTokens: 0, finishedAt: new Date(0).toISOString() });

export interface DemoSubmission {
  data: Omit<Prisma.SubmissionUncheckedCreateInput, "createdAt" | "sentAt"> & { minutesAgo: number };
  /** Attach the generated card image (prisma/seed/demo/<file>). */
  photo?: string;
}

/** `bySlug` must hold the seed snapshots; `revisionOf` the template's latest revision id per recipe. */
export function buildDemoSubmissions(bySlug: Map<string, RecipeSnapshot>, revisionOf: (id: string) => string | null): DemoSubmission[] {
  const get = (id: string) => {
    const r = bySlug.get(id);
    if (!r) throw new Error(`Seed recipe ${id} not found`);
    return snapshotToDraft(r);
  };
  const base = { status: "Pending" as const, submittedForReview: true, suggesterKeyHashes: [], submitterEmail: null };
  const list: DemoSubmission[] = [];

  // 1. Clean typed recipe: easy approve.
  const typed = get(HELD_OUT.typed);
  list.push({
    data: { ...base, minutesAgo: 400, type: "NewRecipe", submitterName: "Demo Dana", rawInputs: { text: recipeAsText(typed), url: null }, proposed: draft(typed, { flags: confident(typed) }), extraction: extractionDone("demo-typed") },
  });

  // 2. Photo of a handwritten card: same text, a few fields marked hard to read (values unchanged).
  const card = get(HELD_OUT.card);
  const cardFlags = confident(card);
  cardFlags["serves"] = { missing: "Not in source" };
  cardFlags["groups.1.ingredients.4.displayText"] = { p: "verbatim", c: 0.52 };
  cardFlags["steps.1.text"] = { p: "verbatim", c: 0.58 };
  cardFlags["time"] = { p: "verbatim", c: 0.61 };
  list.push({
    data: {
      ...base,
      minutesAgo: 340,
      type: "NewRecipe",
      submitterName: "Sample Sam",
      rawInputs: { text: null, url: null },
      proposed: draft(card, { flags: cardFlags }),
      extraction: extractionDone("demo-photo"),
    },
    photo: CARD_FILE,
  });

  // 3. URL import that left out the oven temperature: the `extra` field and the preheat step are removed, nothing else.
  const full = get(HELD_OUT.url);
  const preheat = full.steps.findIndex((s) => /preheat the oven/i.test(s.text));
  if (preheat < 0 || !full.extra) throw new Error("Expected a preheat step and oven note in the URL demo recipe");
  const noTemp: DraftRecipe = { ...full, extra: null, sourceUrl: DEMO_URL, steps: full.steps.filter((_, i) => i !== preheat) };
  const urlFlags = confident(noTemp);
  urlFlags["extra"] = { missing: "No oven temperature on the page" };
  list.push({
    data: {
      ...base,
      minutesAgo: 280,
      type: "NewRecipe",
      submitterName: "Test Taylor",
      rawInputs: { text: null, url: DEMO_URL, fetched: { finalUrl: DEMO_URL, title: noTemp.title, jsonLd: null, text: recipeAsText(noTemp), htmlKey: null } },
      proposed: draft(noTemp, { flags: urlFlags, missingOther: [{ path: "steps", label: "The page never says what temperature to bake at." }] }),
      extraction: extractionDone("demo-url"),
    },
  });

  // 4. Suggested edit: one field, the title shortened to the name the browse list already uses.
  const trout = get(TITLE_EDIT_OF);
  list.push({
    data: {
      ...base,
      minutesAgo: 220,
      type: "EditRecipe",
      targetRecipeId: TITLE_EDIT_OF,
      baseRevisionId: revisionOf(TITLE_EDIT_OF),
      submitterName: "Example Eli",
      submitterNote: "Shorter title so it fits on the card.",
      rawInputs: { text: null, url: null },
      proposed: draft({ ...trout, title: shortTitle(trout.title) }),
      extraction: { status: "done", engine: "none", finishedAt: new Date(0).toISOString() },
    },
  });

  // 5. Another edit: one note removed.
  const burgers = get(NOTE_EDIT_OF);
  list.push({
    data: {
      ...base,
      minutesAgo: 160,
      type: "EditRecipe",
      targetRecipeId: NOTE_EDIT_OF,
      baseRevisionId: revisionOf(NOTE_EDIT_OF),
      submitterName: "Placeholder Pat",
      submitterNote: "Suggesting the last note comes out.",
      rawInputs: { text: null, url: null },
      proposed: draft({ ...burgers, notes: burgers.notes.slice(0, -1) }),
      extraction: { status: "done", engine: "none", finishedAt: new Date(0).toISOString() },
    },
  });

  // 6. Duplicate of a recipe already in the collection: should be declined.
  const dup = get(DUPLICATE_OF);
  list.push({
    data: { ...base, minutesAgo: 100, type: "NewRecipe", submitterName: "Fictional Fran", rawInputs: { text: recipeAsText(dup), url: null }, proposed: draft(dup, { flags: confident(dup) }), extraction: extractionDone("demo-typed") },
  });

  // 7. Obviously incomplete: ingredients only, no steps or notes. Request changes.
  const partial: DraftRecipe = { ...get(INCOMPLETE_FROM), steps: [], notes: [] };
  list.push({
    data: {
      ...base,
      minutesAgo: 40,
      type: "NewRecipe",
      submitterName: "Mock Morgan",
      rawInputs: { text: recipeAsText(partial), url: null },
      proposed: draft(partial, { flags: confident(partial), missingOther: [{ path: "steps", label: "No instructions were included." }] }),
      extraction: extractionDone("demo-typed"),
    },
  });

  return list;
}

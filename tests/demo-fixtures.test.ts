import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { seedDemoTemplate } from "../prisma/seed-demo";
import { snapshotToDraft, type Draft, type DraftRecipe } from "../src/lib/recipe/draft";
import { SeedFileSchema } from "../src/lib/recipe/schema";
import { shortTitle } from "../src/lib/shopping";
import { buildDemoSubmissions, DUPLICATE_OF, HELD_OUT, INCOMPLETE_FROM, NOTE_EDIT_OF, recipeAsText, TITLE_EDIT_OF } from "../src/server/demo/fixtures";
import { localStorage } from "../src/server/storage";
import { ROOT, testDb, wipe } from "./helpers";

const file = SeedFileSchema.parse(JSON.parse(fs.readFileSync(path.join(ROOT, "prisma/seed/recipes.json"), "utf8")));
const bySlug = new Map(file.recipes.map((r) => [r.id, r]));
const src = (id: string) => snapshotToDraft(bySlug.get(id)!);
const subs = buildDemoSubmissions(bySlug, () => "rev");
const recipeOf = (i: number) => (subs[i]!.data.proposed as unknown as Draft).recipe;
const without = (r: DraftRecipe, ...keys: (keyof DraftRecipe)[]) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k as keyof DraftRecipe)));

describe("demo submissions are copies of the real recipes", () => {
  it("typed, handwritten and duplicate cases are exact copies", () => {
    expect(recipeOf(0)).toEqual(src(HELD_OUT.typed));
    expect(recipeOf(1)).toEqual(src(HELD_OUT.card));
    expect(recipeOf(5)).toEqual(src(DUPLICATE_OF));
  });

  it("the URL import only drops the oven temperature (note and preheat step)", () => {
    const full = src(HELD_OUT.url);
    const r = recipeOf(2);
    expect(without(r, "extra", "steps", "sourceUrl")).toEqual(without(full, "extra", "steps", "sourceUrl"));
    expect(r.extra).toBeNull();
    expect(r.steps).toEqual(full.steps.filter((s) => !/preheat the oven/i.test(s.text)));
    expect(r.steps).toHaveLength(full.steps.length - 1);
    expect(JSON.stringify(r)).not.toMatch(/425/);
  });

  it("edits change exactly one field, to a value derived from the recipe", () => {
    const trout = src(TITLE_EDIT_OF);
    expect(recipeOf(3)).toEqual({ ...trout, title: shortTitle(trout.title) });
    expect(recipeOf(3).title).not.toBe(trout.title);
    const burgers = src(NOTE_EDIT_OF);
    expect(recipeOf(4)).toEqual({ ...burgers, notes: burgers.notes.slice(0, -1) });
  });

  it("the incomplete one only drops steps and notes", () => {
    expect(recipeOf(6)).toEqual({ ...src(INCOMPLETE_FROM), steps: [], notes: [] });
  });

  it("typed text carries every line verbatim", () => {
    const r = src(HELD_OUT.typed);
    const text = recipeAsText(r);
    for (const g of r.groups) for (const i of g.ingredients) expect(text).toContain(i.displayText);
    for (const s of r.steps) expect(text).toContain(s.text);
    for (const n of r.notes) expect(text).toContain(n);
  });

  it("submitters are clearly fake and have no email", () => {
    for (const s of subs) {
      expect(s.data.submitterName).toMatch(/^(Demo|Sample|Test|Example|Placeholder|Fictional|Mock) /);
      expect(s.data.submitterEmail).toBeNull();
    }
  });
});

describe("demo template seed", () => {
  const db = testDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pantry-demo-"));
  afterAll(async () => {
    await wipe(db);
    await db.$disconnect();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("holds three recipes back and queues the demo submissions", async () => {
    await seedDemoTemplate(testDb(), localStorage(dir));
    expect(await db.recipe.count()).toBe(13);
    expect(await db.recipe.count({ where: { id: { in: Object.values(HELD_OUT) } } })).toBe(0);
    expect(await db.submission.count({ where: { status: "Pending", submittedForReview: true } })).toBe(7);
    const edit = await db.submission.findFirst({ where: { targetRecipeId: TITLE_EDIT_OF } });
    expect(edit!.baseRevisionId).toBeTruthy();
    const media = await db.media.findFirst({ where: { submissionId: { not: null } } });
    expect(fs.existsSync(path.join(dir, media!.storageKey))).toBe(true);
    expect(await db.user.findUnique({ where: { id: "demo-owner" } })).toBeTruthy();
  });
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDatabase } from "../prisma/seed";
import type { SessionUser } from "../src/server/auth";
import { fixtureExtractor } from "../src/server/extract";
import type { Extractor } from "../src/server/extract/claude";
import { ExtractionError } from "../src/server/extract/claude";
import { ImageError, processImage } from "../src/server/images";
import { listRevisions, restoreRevision, setRecipeStatus, updateRecipe } from "../src/server/recipe-admin";
import { getRecipe } from "../src/server/recipes";
import { localStorage } from "../src/server/storage";
import { createSubmission, discardSubmission, publishSubmission, runExtraction, saveDraft, SubmissionError } from "../src/server/submissions";
import { DraftSchema, type Draft } from "../src/lib/recipe/draft";
import { ROOT, testDb, wipe } from "./helpers";

const db = testDb();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pantry-media-"));
const storage = localStorage(dir);
const extractor = fixtureExtractor(path.join(ROOT, "tests/fixtures/extraction-test-card.json"));
let owner: SessionUser, editor: SessionUser, editor2: SessionUser;

async function card(w = 3000, h = 2000) {
  return sharp({ create: { width: w, height: h, channels: 3, background: "#f4ead5" } })
    .jpeg()
    .withMetadata({ orientation: 6, exif: { IFD0: { Copyright: "secret-exif-marker" } } })
    .toBuffer();
}
const reviewed = (d: Draft): Draft => ({ ...d, recipe: { ...d.recipe, extra: "Oven 350°F", sourceLabel: "Test card", steps: d.recipe.steps.map((s, i) => (i === 1 ? { ...s, timer: "20 minutes" } : s)) } });

beforeAll(async () => {
  await wipe(db);
  await seedDatabase(db, { log: false });
});
afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  await db.media.deleteMany();
  await db.submission.deleteMany();
  await db.recipeRevision.deleteMany({ where: { recipe: { id: { startsWith: "test-card-rice" } } } });
  await db.recipe.deleteMany({ where: { id: { startsWith: "test-card-rice" } } });
  await db.setting.deleteMany({ where: { key: "editorsPublishDirectly" } });
  await db.user.deleteMany();
  const mk = (email: string, role: "Owner" | "Editor", name: string) => db.user.create({ data: { email, role, name } });
  const [o, e, e2] = await Promise.all([mk("o@test", "Owner", "Olive"), mk("e@test", "Editor", "Cole"), mk("e2@test", "Editor", "Dana")]);
  owner = { id: o.id, email: o.email, name: o.name, role: "Owner" };
  editor = { id: e.id, email: e.email, name: e.name, role: "Editor" };
  editor2 = { id: e2.id, email: e2.email, name: e2.name, role: "Editor" };
});

describe("image processing", () => {
  it("rotates per EXIF, strips metadata and caps the long edge at 2000px", async () => {
    const out = await processImage(await card());
    expect(out.contentType).toBe("image/jpeg");
    expect([out.width, out.height]).toEqual([1333, 2000]); // rotated 90° then scaled
    const meta = await sharp(out.data).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(out.data.includes(Buffer.from("secret-exif-marker"))).toBe(false);
  });
  it("keeps PNG as PNG and rejects non-images", async () => {
    const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: "#fff" } }).png().toBuffer();
    expect((await processImage(png)).contentType).toBe("image/png");
    await expect(processImage(Buffer.from("not an image"))).rejects.toBeInstanceOf(ImageError);
  });
});

describe("storage", () => {
  it("round-trips and rejects path traversal", async () => {
    await storage.put("a/b.txt", Buffer.from("hi"), "text/plain");
    expect((await storage.get("a/b.txt"))?.toString()).toBe("hi");
    expect(await storage.get("a/missing.txt")).toBeNull();
    await expect(storage.put("../x", Buffer.from(""), "text/plain")).rejects.toThrow();
  });
});

describe("photo → review → publish", () => {
  it("keeps the original, flags gaps, and publishes with a revision and linked original", async () => {
    const id = await createSubmission(db, storage, editor, { photos: [await card()], text: null, url: null });
    const media = await db.media.findMany({ where: { submissionId: id } });
    expect(media).toHaveLength(1);
    expect(await storage.get(media[0]!.storageKey)).not.toBeNull();

    const state = await runExtraction(db, storage, extractor, id);
    expect(state).toMatchObject({ status: "done", engine: "fixture" });
    const sub = await db.submission.findUniqueOrThrow({ where: { id } });
    const draft = DraftSchema.parse(sub.proposed);
    expect(draft.flags["extra"]?.missing).toBeTruthy();

    // Not publishable until the source is filled in (fixture's sourceLabel is null).
    const bad = await publishSubmission(db, id, editor, draft);
    expect(bad).toMatchObject({ status: "invalid" });

    const res = await publishSubmission(db, id, editor, reviewed(draft));
    expect(res).toEqual({ status: "published", recipeId: "test-card-rice" });
    const recipe = await getRecipe(db, "test-card-rice");
    expect(recipe?.extra).toBe("Oven 350°F");
    expect(recipe?.groups[1]!.ingredients[0]!.displayText).toBe("1/2 tsp test salt"); // unchanged
    const revs = await db.recipeRevision.findMany({ where: { recipeId: "test-card-rice" } });
    expect(revs).toHaveLength(1);
    expect(revs[0]!.reason).toBe("Added from photo by Cole");
    expect(await db.media.count({ where: { recipeId: "test-card-rice" } })).toBe(1);
    expect((await db.submission.findUniqueOrThrow({ where: { id } })).status).toBe("Approved");
    expect((await db.recipe.findUniqueOrThrow({ where: { id: "test-card-rice" } })).createdById).toBe(editor.id);

    // Second publish refused; a duplicate title gets a new slug.
    await expect(publishSubmission(db, id, editor, reviewed(draft))).rejects.toBeInstanceOf(SubmissionError);
    const id2 = await createSubmission(db, storage, owner, { photos: [], text: "card text", url: null });
    await runExtraction(db, storage, extractor, id2);
    const d2 = DraftSchema.parse((await db.submission.findUniqueOrThrow({ where: { id: id2 } })).proposed);
    expect(await publishSubmission(db, id2, owner, reviewed(d2))).toEqual({ status: "published", recipeId: "test-card-rice-2" });
  });

  it("falls back to an empty manual-entry draft when the AI fails", async () => {
    const failing: Extractor = async () => {
      throw new ExtractionError("The AI's answer didn't validate.");
    };
    const id = await createSubmission(db, storage, editor, { photos: [], text: "x", url: null });
    const st = await runExtraction(db, storage, failing, id);
    expect(st.status).toBe("failed");
    const d = DraftSchema.parse((await db.submission.findUniqueOrThrow({ where: { id } })).proposed);
    expect(d.recipe.title).toBe("");
    expect(d.recipe.steps).toEqual([]);
  });

  it("enforces permissions, editor review setting and discard", async () => {
    const id = await createSubmission(db, storage, editor, { photos: [], text: "x", url: null });
    await runExtraction(db, storage, extractor, id);
    const d = reviewed(DraftSchema.parse((await db.submission.findUniqueOrThrow({ where: { id } })).proposed));
    await expect(saveDraft(db, id, editor2, d)).rejects.toMatchObject({ status: 403 });
    await saveDraft(db, id, owner, d);

    await db.setting.create({ data: { key: "editorsPublishDirectly", value: false } });
    expect(await publishSubmission(db, id, editor, d)).toEqual({ status: "submitted_for_review" });
    expect(await db.recipe.findUnique({ where: { id: "test-card-rice" } })).toBeNull();
    expect(await publishSubmission(db, id, owner, d)).toMatchObject({ status: "published" });
    const rev = await db.recipeRevision.findFirstOrThrow({ where: { recipeId: "test-card-rice" } });
    expect(rev.reason).toBe("Added from text by Cole; approved by Olive");

    const id3 = await createSubmission(db, storage, editor, { photos: [], text: "y", url: null });
    await discardSubmission(db, id3, editor);
    const s3 = await db.submission.findUniqueOrThrow({ where: { id: id3 } });
    expect(s3.status).toBe("Discarded");
    expect(s3.rawInputs).toMatchObject({ text: "y" }); // kept
  });
});

describe("editing, history and restore", () => {
  it("writes a revision per change and restores old versions (owner only)", async () => {
    const id = await createSubmission(db, storage, editor, { photos: [], text: "x", url: null });
    await runExtraction(db, storage, extractor, id);
    const d = reviewed(DraftSchema.parse((await db.submission.findUniqueOrThrow({ where: { id } })).proposed));
    await publishSubmission(db, id, editor, d);

    const edited = { ...d.recipe, description: "Edited by Cole" };
    expect(await updateRecipe(db, editor, "test-card-rice", edited)).toEqual({ ok: true, changed: true });
    expect(await updateRecipe(db, editor, "test-card-rice", edited)).toEqual({ ok: true, changed: false }); // no-op
    await expect(updateRecipe(db, editor2, "test-card-rice", edited)).rejects.toMatchObject({ status: 403 });
    // Editors can't touch seeded (household) recipes; the owner can.
    await expect(updateRecipe(db, editor, "pastelon", edited)).rejects.toMatchObject({ status: 403 });

    let revs = await listRevisions(db, "test-card-rice");
    expect(revs.map((r) => r.reason)).toEqual(["Edited by Cole", "Added from text by Cole"]);
    await expect(restoreRevision(db, editor, "test-card-rice", revs[1]!.id)).rejects.toMatchObject({ status: 403 });
    await restoreRevision(db, owner, "test-card-rice", revs[1]!.id);
    expect((await getRecipe(db, "test-card-rice"))?.description).toBe(d.recipe.description);
    revs = await listRevisions(db, "test-card-rice");
    expect(revs).toHaveLength(3);
    expect(revs[0]!.reason).toMatch(/^Restored version from /);
    expect(revs[0]!.author).toBe("Olive");

    await setRecipeStatus(db, owner, "test-card-rice", "Archived");
    expect((await getRecipe(db, "test-card-rice"))?.status).toBe("Archived");
    expect(await db.recipeRevision.count({ where: { recipeId: "test-card-rice" } })).toBe(4);
  });
});

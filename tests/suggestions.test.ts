import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { seedDatabase } from "../prisma/seed";
import { DraftSchema, type Draft } from "../src/lib/recipe/draft";
import { sha256, type SessionUser } from "../src/server/auth";
import { fixtureExtractor } from "../src/server/extract";
import type { Mail } from "../src/server/mail";
import { getRecipe } from "../src/server/recipes";
import { approveSubmission, declineSubmission, notifyOwnerOfSubmission, queueCount, requestChanges } from "../src/server/review";
import { localStorage } from "../src/server/storage";
import { createEditSuggestion, createSuggestion, loadForSuggester, saveSuggesterDraft, sendSuggestion, SUGGESTIONS_PER_IP_PER_DAY } from "../src/server/suggestions";
import { publishSubmission, runExtraction } from "../src/server/submissions";
import { ROOT, testDb, wipe } from "./helpers";

const db = testDb();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pantry-sugg-"));
const storage = localStorage(dir);
const extractor = fixtureExtractor(path.join(ROOT, "tests/fixtures/extraction-test-card.json"));
const outbox: Mail[] = [];
const mailer = async (m: Mail) => void outbox.push(m);
let owner: SessionUser, editor: SessionUser;
let ipN = 0;
const base = () => ({ name: "Maria", email: "Maria@Example.invalid", honeypot: "", ip: `10.0.0.${++ipN}`, photos: [], text: "card text", url: null });
const proposed = async (id: string) => DraftSchema.parse((await db.submission.findUniqueOrThrow({ where: { id } })).proposed);
const fill = (d: Draft): Draft => ({ ...d, recipe: { ...d.recipe, sourceLabel: "Maria's card" } });

beforeAll(async () => {
  await wipe(db);
  await seedDatabase(db, { log: false });
});
afterAll(async () => {
  await db.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  outbox.length = 0;
  await db.media.deleteMany();
  await db.submission.deleteMany();
  await db.recipe.deleteMany({ where: { id: { startsWith: "test-card-rice" } } });
  await db.user.deleteMany();
  const o = await db.user.create({ data: { email: "o@test", role: "Owner", name: "Cole" } });
  const e = await db.user.create({ data: { email: "e@test", role: "Editor", name: "Dana" } });
  owner = { id: o.id, email: o.email, name: o.name, role: "Owner" };
  editor = { id: e.id, email: e.email, name: e.name, role: "Editor" };
});

describe("public suggestions", () => {
  it("suggester fixes the extracted card, sends it, Cole is notified and approves; suggester is emailed", async () => {
    const { id, key } = await createSuggestion(db, storage, base());
    const sub = await db.submission.findUniqueOrThrow({ where: { id } });
    expect(sub.suggesterKeyHashes).toEqual([sha256(key)]); // only the hash is stored
    expect(sub.submitterUserId).toBeNull();
    await runExtraction(db, storage, extractor, id);
    await expect(loadForSuggester(db, id, "wrong")).rejects.toMatchObject({ status: 404 });

    const d = await proposed(id);
    expect(await sendSuggestion(db, id, key, d, null)).toMatchObject({ ok: false }); // needs a source
    await saveSuggesterDraft(db, id, key, fill(d));
    expect(await queueCount(db)).toBe(0); // not sent yet
    expect(await sendSuggestion(db, id, key, fill(d), "From my grandmother")).toEqual({ ok: true });
    expect(await queueCount(db)).toBe(1);
    await expect(saveSuggesterDraft(db, id, key, fill(d))).rejects.toMatchObject({ status: 409 }); // locked once sent

    const slack: string[] = [];
    await notifyOwnerOfSubmission(db, id, "https://p.test", async (_c, text) => (slack.push(text), { ok: true, sent: true, channel: "D1" }));
    expect(slack[0]).toBe(`New recipe suggestion from Maria: "TEST Card Rice"\nReview it: https://p.test/admin/review/${id}`);

    await expect(approveSubmission(db, id, editor, fill(d), mailer, "u")).rejects.toMatchObject({ status: 403 });
    const res = await approveSubmission(db, id, owner, fill(d), mailer, "https://p.test");
    expect(res).toEqual({ status: "published", recipeId: "test-card-rice" });
    const rev = await db.recipeRevision.findFirstOrThrow({ where: { recipeId: "test-card-rice" } });
    expect(rev.reason).toBe("Added from text suggested by Maria; approved by Cole");
    expect(outbox[0]).toMatchObject({ to: "maria@example.invalid", subject: "TEST Card Rice was added to Pantry" });
    expect(await queueCount(db)).toBe(0);
  });

  it("approve with changes is recorded", async () => {
    const { id, key } = await createSuggestion(db, storage, base());
    await runExtraction(db, storage, extractor, id);
    const d = fill(await proposed(id));
    await sendSuggestion(db, id, key, d, null);
    const changed = { ...d, recipe: { ...d.recipe, serves: "6" } };
    await approveSubmission(db, id, owner, changed, mailer, "u");
    const rev = await db.recipeRevision.findFirstOrThrow({ where: { recipeId: "test-card-rice" } });
    expect(rev.reason).toBe("Added from text suggested by Maria; approved with changes by Cole");
    expect(outbox[0]!.text).toContain("with a few changes");
  });

  it("request changes → new emailed key → suggester revises and resends; decline keeps the record", async () => {
    const { id, key } = await createSuggestion(db, storage, base());
    await runExtraction(db, storage, extractor, id);
    const d = fill(await proposed(id));
    await sendSuggestion(db, id, key, d, null);
    await expect(requestChanges(db, id, owner, "  ", mailer, "u")).rejects.toThrow();
    await requestChanges(db, id, owner, "Please add the oven temperature.", mailer, "https://p.test");
    const mail = outbox[0]!;
    expect(mail.text).toContain("Please add the oven temperature.");
    const emailed = decodeURIComponent(mail.text.match(/key=([^\s]+)/)![1]!);
    // Both the original cookie key and the emailed key work
    await loadForSuggester(db, id, key);
    await loadForSuggester(db, id, emailed);
    expect(await queueCount(db)).toBe(0);
    await saveSuggesterDraft(db, id, emailed, { ...d, recipe: { ...d.recipe, extra: "Oven 350°F" } });
    expect(await sendSuggestion(db, id, emailed, { ...d, recipe: { ...d.recipe, extra: "Oven 350°F" } }, null)).toEqual({ ok: true });
    expect(await queueCount(db)).toBe(1);
    await declineSubmission(db, id, owner, "We have one like it.", mailer);
    const s = await db.submission.findUniqueOrThrow({ where: { id } });
    expect(s).toMatchObject({ status: "Declined", reviewerNote: "We have one like it." });
    expect(outbox.at(-1)!.text).toContain("Note from Cole: We have one like it.");
    await expect(declineSubmission(db, id, owner, null, mailer)).rejects.toMatchObject({ status: 409 });
  });

  it("honeypot and per-IP daily limit", async () => {
    await expect(createSuggestion(db, storage, { ...base(), honeypot: "http://spam" })).rejects.toMatchObject({ status: 400 });
    const ip = "203.0.113.9";
    for (let i = 0; i < SUGGESTIONS_PER_IP_PER_DAY; i++) await createSuggestion(db, storage, { ...base(), ip });
    await expect(createSuggestion(db, storage, { ...base(), ip })).rejects.toMatchObject({ status: 429 });
    await expect(createSuggestion(db, storage, { ...base(), name: " " })).rejects.toThrow("Add your name.");
  });
});

describe("suggested edits", () => {
  it("starts from the current recipe and applies to it on approval, keeping id and position", async () => {
    const before = (await getRecipe(db, "burgers"))!;
    const { id, key } = await createEditSuggestion(db, storage, "burgers", base());
    const d = await proposed(id);
    expect(d.recipe.title).toBe(before.title);
    const changed = structuredClone(d);
    changed.recipe.notes = [...changed.recipe.notes, "TEST suggested note"];
    expect(await sendSuggestion(db, id, key!, changed, "Added a tip")).toEqual({ ok: true });
    const revsBefore = await db.recipeRevision.count({ where: { recipeId: "burgers" } });
    expect(await approveSubmission(db, id, owner, changed, mailer, "u")).toEqual({ status: "published", recipeId: "burgers" });
    const after = (await getRecipe(db, "burgers"))!;
    expect(after.notes.at(-1)).toBe("TEST suggested note");
    expect(after.position).toBe(before.position);
    expect(await db.recipeRevision.count({ where: { recipeId: "burgers" } })).toBe(revsBefore + 1);
    const rev = await db.recipeRevision.findFirstOrThrow({ where: { recipeId: "burgers" }, orderBy: { createdAt: "desc" } });
    expect(rev.reason).toBe("Edit suggested by Maria; approved by Cole");
    // put the seeded recipe back exactly
    const { saveRecipe } = await import("../src/server/recipes");
    await saveRecipe(db, before, { reason: "test cleanup" });
  });

  it("an Editor's edit to someone else's recipe goes to the Owner", async () => {
    const { id } = await createEditSuggestion(db, storage, "burgers", { user: editor });
    const d = await proposed(id);
    expect(await publishSubmission(db, id, editor, d)).toEqual({ status: "submitted_for_review" });
    expect(await queueCount(db)).toBe(1);
  });

  it("can't suggest edits to hidden recipes", async () => {
    await expect(createEditSuggestion(db, storage, "nope", base())).rejects.toMatchObject({ status: 404 });
  });
});

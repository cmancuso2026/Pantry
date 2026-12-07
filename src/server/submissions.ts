/**
 * Add-recipe pipeline (SPEC §6): create a Submission with the raw inputs (kept
 * forever), run extraction, let a person review the draft, then publish through
 * saveRecipe() (which writes the revision). No "server-only" import so tests can
 * drive it; dependencies are passed in.
 */
import crypto from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { DraftSchema, draftToSnapshot, emptyDraftRecipe, slugify, type Draft, type DraftRecipe } from "../lib/recipe/draft";
import type { SessionUser } from "./auth";
import { saveRecipe } from "./recipes";
import type { Storage } from "./storage";
import { processImage } from "./images";
import { ExtractionError, type ExtractContext, type Extractor, type ImageInput } from "./extract/claude";
import { extractionToDraft } from "./extract/to-draft";
import { fetchRecipePage, UrlImportError } from "./extract/url";

export const MAX_PHOTOS = 10;

export interface RawInputs {
  text: string | null;
  url: string | null;
  fetched?: { finalUrl: string; title: string | null; jsonLd: unknown; text: string; htmlKey: string } | null;
  fetchError?: string | null;
}

export type ExtractionState =
  | { status: "pending" | "running"; startedAt?: string }
  | {
      status: "done" | "failed";
      error?: string;
      engine?: string;
      model?: string;
      attempts?: number;
      latencyMs?: number;
      inputTokens?: number;
      outputTokens?: number;
      finishedAt: string;
    };

export class SubmissionError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
  }
}

export async function getSetting<T>(db: PrismaClient, key: string, fallback: T): Promise<T> {
  const s = await db.setting.findUnique({ where: { key } });
  return s ? (s.value as T) : fallback;
}
export const editorsPublishDirectly = (db: PrismaClient) => getSetting(db, "editorsPublishDirectly", true);

async function extractContext(db: PrismaClient): Promise<ExtractContext> {
  const [categories, icons, storeCategories] = await Promise.all([
    db.category.findMany({ orderBy: { position: "asc" } }),
    db.icon.findMany({ orderBy: { id: "asc" } }),
    db.storeCategory.findMany({ orderBy: { position: "asc" } }),
  ]);
  return { categories, iconIds: icons.map((i) => i.id), storeCategories };
}

export async function createSubmission(
  db: PrismaClient,
  storage: Storage,
  by: SessionUser,
  input: { photos: Buffer[]; text: string | null; url: string | null },
): Promise<string> {
  const text = input.text?.trim() || null;
  const url = input.url?.trim() || null;
  if (!input.photos.length && !text && !url) throw new SubmissionError("Add a photo, some text, or a link.");
  if (input.photos.length > MAX_PHOTOS) throw new SubmissionError(`Up to ${MAX_PHOTOS} photos per recipe.`);
  if (text && text.length > 50_000) throw new SubmissionError("That text is too long (50,000 characters max).");
  // Process every photo before storing anything, so a bad file fails the whole submission cleanly.
  const processed = await Promise.all(input.photos.map((p) => processImage(p)));
  const raw: RawInputs = { text, url };
  const sub = await db.submission.create({
    data: {
      type: "NewRecipe",
      submitterName: by.name || by.email,
      submitterEmail: by.email,
      submitterUserId: by.id,
      rawInputs: raw as unknown as Prisma.InputJsonValue,
      extraction: { status: "pending" } satisfies ExtractionState,
    },
  });
  for (const [i, img] of processed.entries()) {
    const key = `submissions/${sub.id}/${i}-${crypto.randomBytes(6).toString("hex")}.${img.contentType === "image/png" ? "png" : "jpg"}`;
    await storage.put(key, img.data, img.contentType);
    await db.media.create({
      data: { submissionId: sub.id, kind: "source", storageKey: key, contentType: img.contentType, width: img.width, height: img.height, bytes: img.data.length, position: i },
    });
  }
  return sub.id;
}

/** Runs (or re-runs) extraction for a submission. Never throws: failures become a manual-entry draft. */
export async function runExtraction(db: PrismaClient, storage: Storage, extractor: Extractor, id: string): Promise<ExtractionState> {
  const sub = await db.submission.findUnique({ where: { id }, include: { media: { orderBy: { position: "asc" } } } });
  if (!sub) throw new SubmissionError("Not found", 404);
  await db.submission.update({ where: { id }, data: { extraction: { status: "running", startedAt: new Date().toISOString() } } });
  const raw = sub.rawInputs as unknown as RawInputs;
  const ctx = await extractContext(db);
  const fallbackRecipe = emptyDraftRecipe({ categoryId: ctx.categories[0]?.id ?? "", icon: ctx.iconIds.includes("pot") ? "pot" : (ctx.iconIds[0] ?? "") });

  // URL: fetch once, keep the snapshot.
  if (raw.url && !raw.fetched) {
    try {
      const page = await fetchRecipePage(raw.url);
      const htmlKey = `submissions/${id}/page-${crypto.randomBytes(6).toString("hex")}.html`;
      await storage.put(htmlKey, Buffer.from(page.html, "utf8"), "text/html; charset=utf-8");
      raw.fetched = { finalUrl: page.finalUrl, title: page.title, jsonLd: page.jsonLd, text: page.text, htmlKey };
      raw.fetchError = null;
    } catch (e) {
      raw.fetchError = e instanceof UrlImportError ? e.message : "Couldn't fetch that page.";
    }
    await db.submission.update({ where: { id }, data: { rawInputs: raw as unknown as Prisma.InputJsonValue } });
  }

  const images: ImageInput[] = [];
  for (const m of sub.media) {
    const data = await storage.get(m.storageKey);
    if (data) images.push({ data, contentType: m.contentType === "image/png" ? "image/png" : "image/jpeg" });
  }
  if (!images.length && !raw.text && !raw.fetched) {
    const state: ExtractionState = { status: "failed", error: raw.fetchError ?? "Nothing to read.", finishedAt: new Date().toISOString() };
    const draft: Draft = { recipe: { ...fallbackRecipe, sourceUrl: raw.url }, flags: {}, missingOther: [], groupingInferred: false, unreadable: [] };
    await db.submission.update({ where: { id }, data: { extraction: state, proposed: draft as unknown as Prisma.InputJsonValue } });
    return state;
  }

  let state: ExtractionState;
  let draft: Draft;
  try {
    const { output, meta } = await extractor(
      { images, text: raw.text, page: raw.fetched ? { finalUrl: raw.fetched.finalUrl, title: raw.fetched.title, jsonLd: raw.fetched.jsonLd, text: raw.fetched.text } : null },
      ctx,
    );
    draft = extractionToDraft(output);
    if (raw.fetched && !draft.recipe.sourceUrl) draft.recipe.sourceUrl = raw.fetched.finalUrl;
    state = { status: "done", ...meta, finishedAt: new Date().toISOString(), ...(output.isRecipe ? {} : { error: "This doesn't look like a recipe." }) };
  } catch (e) {
    const meta = e instanceof ExtractionError ? e.meta : undefined;
    const message = e instanceof ExtractionError ? e.message : `The AI couldn't be reached (${(e as Error).message.slice(0, 200)}).`;
    state = { status: "failed", error: `${message} You can enter the recipe below.`, ...meta, finishedAt: new Date().toISOString() };
    draft = { recipe: { ...fallbackRecipe, sourceUrl: raw.fetched?.finalUrl ?? raw.url }, flags: {}, missingOther: [], groupingInferred: false, unreadable: [] };
  }
  console.log(JSON.stringify({ evt: "extraction", submissionId: id, ...state }));
  await db.submission.update({ where: { id }, data: { extraction: state, proposed: draft as unknown as Prisma.InputJsonValue } });
  return state;
}

export async function loadSubmissionFor(db: PrismaClient, id: string, viewer: SessionUser) {
  const sub = await db.submission.findUnique({ where: { id }, include: { media: { orderBy: { position: "asc" } } } });
  if (!sub) throw new SubmissionError("Not found", 404);
  if (viewer.role !== "Owner" && sub.submitterUserId !== viewer.id) throw new SubmissionError("Not allowed", 403);
  return sub;
}

function assertOpen(status: string) {
  if (status !== "Pending" && status !== "ChangesRequested") throw new SubmissionError(`This submission is already ${status.toLowerCase()}.`, 409);
}

export async function saveDraft(db: PrismaClient, id: string, viewer: SessionUser, draft: Draft) {
  const sub = await loadSubmissionFor(db, id, viewer);
  assertOpen(sub.status);
  const d = DraftSchema.parse(draft);
  await db.submission.update({ where: { id }, data: { proposed: d as unknown as Prisma.InputJsonValue } });
}

async function uniqueId(db: PrismaClient, title: string) {
  const base = slugify(title);
  for (let n = 1; n < 1000; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    if (!(await db.recipe.findUnique({ where: { id }, select: { id: true } }))) return id;
  }
  return `${base}-${crypto.randomBytes(3).toString("hex")}`;
}

export type PublishResult = { status: "published"; recipeId: string } | { status: "submitted_for_review" } | { status: "invalid"; problems: string[] };

export async function publishSubmission(db: PrismaClient, id: string, viewer: SessionUser, draft: Draft): Promise<PublishResult> {
  const sub = await loadSubmissionFor(db, id, viewer);
  assertOpen(sub.status);
  const d = DraftSchema.parse(draft);
  const probe = draftToSnapshot(d.recipe, { id: "probe", position: 0, status: "Published" });
  if (!probe.ok) return { status: "invalid", problems: probe.problems };
  const categoryOk = await db.category.findUnique({ where: { id: d.recipe.categoryId } });
  const iconOk = await db.icon.findUnique({ where: { id: d.recipe.icon } });
  if (!categoryOk || !iconOk) return { status: "invalid", problems: ["Pick a category and an icon."] };

  await db.submission.update({ where: { id }, data: { proposed: d as unknown as Prisma.InputJsonValue } });
  if (viewer.role !== "Owner" && !(await editorsPublishDirectly(db))) {
    await db.submission.update({ where: { id }, data: { submittedForReview: true } });
    return { status: "submitted_for_review" };
  }

  const recipeId = await uniqueId(db, d.recipe.title);
  const maxPos = await db.recipe.aggregate({ _max: { position: true } });
  const built = draftToSnapshot(d.recipe, { id: recipeId, position: (maxPos._max.position ?? -1) + 1, status: "Published" });
  if (!built.ok) return { status: "invalid", problems: built.problems };
  const how = sub.media.length ? "photo" : (sub.rawInputs as unknown as RawInputs).url ? "link" : "text";
  await saveRecipe(db, built.snapshot, {
    authorId: viewer.id,
    reason: sub.submitterUserId === viewer.id ? `Added from ${how} by ${viewer.name || viewer.email}` : `Added from ${how} by ${sub.submitterName}; approved by ${viewer.name || viewer.email}`,
  });
  await db.recipe.update({ where: { id: recipeId }, data: { createdById: sub.submitterUserId } });
  await db.media.updateMany({ where: { submissionId: id }, data: { recipeId } });
  await db.submission.update({
    where: { id },
    data: { status: "Approved", decidedById: viewer.id, decidedAt: new Date(), publishedRecipeId: recipeId, submittedForReview: false },
  });
  return { status: "published", recipeId };
}

export async function discardSubmission(db: PrismaClient, id: string, viewer: SessionUser) {
  const sub = await loadSubmissionFor(db, id, viewer);
  assertOpen(sub.status);
  // Never deleted (SPEC §7): status only; originals are kept.
  await db.submission.update({ where: { id }, data: { status: "Discarded", decidedById: viewer.id, decidedAt: new Date(), reviewerNote: "Discarded" } });
}

export type { DraftRecipe };

/**
 * Public suggestions (SPEC §7). Suggesters have no account: each submission gets
 * a private random key (kept in the suggester's cookie, or sent in an emailed
 * link); only its SHA-256 is stored. Honeypot + 5 per IP per day.
 */
import crypto from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { DraftSchema, snapshotToDraft, type Draft } from "../lib/recipe/draft";
import { sha256, type SessionUser } from "./auth";
import { getRecipe } from "./recipes";
import type { Storage } from "./storage";
import { insertSubmission, submitterOf, SubmissionError, type ExtractionState, type Submitter, type SubmissionInput } from "./submissions";
import { draftToSnapshot } from "../lib/recipe/draft";

export const SUGGESTIONS_PER_IP_PER_DAY = 5;
export const newKey = () => crypto.randomBytes(24).toString("base64url");

export interface SuggestInput extends SubmissionInput {
  name: string;
  email: string | null;
  /** Hidden form field; people leave it empty. */
  honeypot: string | null;
  ip: string;
}

async function checkPublicLimits(db: PrismaClient, input: { honeypot: string | null; ip: string; name: string }) {
  if (input.honeypot && input.honeypot.trim()) throw new SubmissionError("Couldn't send that. Try again.", 400);
  if (!input.name.trim()) throw new SubmissionError("Add your name.");
  if (input.name.length > 80) throw new SubmissionError("That name is too long.");
  const ipHash = sha256(`ip:${input.ip}`);
  const recent = await db.submission.count({ where: { ipHash, createdAt: { gt: new Date(Date.now() - 24 * 3600_000) } } });
  if (recent >= SUGGESTIONS_PER_IP_PER_DAY) throw new SubmissionError(`That's ${SUGGESTIONS_PER_IP_PER_DAY} suggestions today from here. Please try again tomorrow.`, 429);
  return ipHash;
}

const suggester = (input: { name: string; email: string | null }): Submitter => ({ name: input.name.trim(), email: input.email?.trim().toLowerCase() || null, userId: null });

/** New-recipe suggestion. Returns the submission id and the suggester's private key. */
export async function createSuggestion(db: PrismaClient, storage: Storage, input: SuggestInput): Promise<{ id: string; key: string }> {
  const ipHash = await checkPublicLimits(db, input);
  const key = newKey();
  const id = await insertSubmission(db, storage, suggester(input), input, { ipHash, suggesterKeyHashes: [sha256(key)] });
  return { id, key };
}

/**
 * Suggested edit to a published recipe: starts from the current version (no AI
 * needed). Signed-in Editors use the same flow for recipes they didn't add.
 */
export async function createEditSuggestion(
  db: PrismaClient,
  storage: Storage,
  recipeId: string,
  by: { user: SessionUser } | SuggestInput,
): Promise<{ id: string; key: string | null }> {
  const recipe = await getRecipe(db, recipeId);
  if (!recipe || (recipe.status !== "Published" && !("user" in by))) throw new SubmissionError("Recipe not found.", 404);
  const latest = await db.recipeRevision.findFirst({ where: { recipeId }, orderBy: { createdAt: "desc" }, select: { id: true } });
  const draft: Draft = { recipe: snapshotToDraft(recipe), flags: {}, missingOther: [], groupingInferred: false, unreadable: [] };
  const common = {
    type: "EditRecipe" as const,
    targetRecipeId: recipeId,
    baseRevisionId: latest?.id ?? null,
    proposed: draft as unknown as Prisma.InputJsonValue,
    extraction: { status: "done", engine: "none", finishedAt: new Date().toISOString() } satisfies ExtractionState,
    requireInput: false,
  };
  if ("user" in by) {
    const id = await insertSubmission(db, storage, submitterOf(by.user), { photos: [], text: null, url: null }, common);
    return { id, key: null };
  }
  const ipHash = await checkPublicLimits(db, by);
  const key = newKey();
  const id = await insertSubmission(db, storage, suggester(by), by, { ...common, ipHash, suggesterKeyHashes: [sha256(key)] });
  return { id, key };
}

/** Loads a submission for whoever holds one of its keys. */
export async function loadForSuggester(db: PrismaClient, id: string, key: string | null | undefined) {
  if (!key) throw new SubmissionError("Not found", 404);
  const sub = await db.submission.findUnique({ where: { id }, include: { media: { orderBy: { position: "asc" } } } });
  if (!sub || sub.submitterUserId || !sub.suggesterKeyHashes.includes(sha256(key))) throw new SubmissionError("Not found", 404);
  return sub;
}

/** The suggester can edit until it's sent, and again if the Owner asks for changes. */
function assertSuggesterCanEdit(sub: { status: string; submittedForReview: boolean }) {
  if (sub.status === "ChangesRequested") return;
  if (sub.status !== "Pending") throw new SubmissionError(`This suggestion was already ${sub.status === "Approved" ? "added" : sub.status.toLowerCase()}.`, 409);
  if (sub.submittedForReview) throw new SubmissionError("This suggestion was already sent. Cole will look at it soon.", 409);
}

export async function saveSuggesterDraft(db: PrismaClient, id: string, key: string, draft: Draft) {
  const sub = await loadForSuggester(db, id, key);
  assertSuggesterCanEdit(sub);
  await db.submission.update({ where: { id }, data: { proposed: DraftSchema.parse(draft) as unknown as Prisma.InputJsonValue } });
}

/** "Send to Cole": validates like a publish, then puts it in the review queue. */
export async function sendSuggestion(db: PrismaClient, id: string, key: string, draft: Draft, note: string | null): Promise<{ ok: true } | { ok: false; problems: string[] }> {
  const sub = await loadForSuggester(db, id, key);
  assertSuggesterCanEdit(sub);
  const d = DraftSchema.parse(draft);
  const probe = draftToSnapshot(d.recipe, { id: "probe", position: 0, status: "Published" });
  if (!probe.ok) return { ok: false, problems: probe.problems };
  const cleanNote = note?.trim().slice(0, 2000) || null;
  await db.submission.update({
    where: { id },
    data: { proposed: d as unknown as Prisma.InputJsonValue, submittedForReview: true, sentAt: new Date(), status: "Pending", submitterNote: cleanNote ?? sub.submitterNote },
  });
  return { ok: true };
}

/** Adds another key (for the emailed "make changes" link). */
export async function addSuggesterKey(db: PrismaClient, id: string): Promise<string> {
  const key = newKey();
  const sub = await db.submission.findUniqueOrThrow({ where: { id }, select: { suggesterKeyHashes: true } });
  await db.submission.update({ where: { id }, data: { suggesterKeyHashes: [...sub.suggesterKeyHashes, sha256(key)].slice(-5) } });
  return key;
}

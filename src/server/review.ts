/**
 * Owner review queue (SPEC §7): approve, approve with changes, decline, request
 * changes. Nothing is deleted. Submitters with an email hear about the decision;
 * Cole gets a Slack message when something new arrives.
 */
import type { PrismaClient, Submission } from "@prisma/client";
import { DraftSchema, type Draft } from "../lib/recipe/draft";
import type { SessionUser } from "./auth";
import type { Mailer } from "./mail";
import type { SlackResult } from "./slack";
import { addSuggesterKey } from "./suggestions";
import { publishSubmission, SubmissionError, type PublishResult } from "./submissions";

const ownerOnly = (v: SessionUser) => {
  if (v.role !== "Owner") throw new SubmissionError("Only the owner can do that.", 403);
};

/** What the Owner needs to act on: sent suggestions and Editor drafts waiting for review. */
export const queueWhere = { status: "Pending" as const, submittedForReview: true };
export const queueCount = (db: PrismaClient) => db.submission.count({ where: queueWhere });

export function titleOf(sub: Pick<Submission, "proposed" | "type">) {
  const d = DraftSchema.safeParse(sub.proposed);
  return (d.success && d.data.recipe.title.trim()) || (sub.type === "EditRecipe" ? "an edit" : "a recipe");
}

export async function notifyOwnerOfSubmission(db: PrismaClient, id: string, appUrl: string, send: (channel: string | null, text: string) => Promise<SlackResult>) {
  const sub = await db.submission.findUnique({ where: { id } });
  if (!sub) return null;
  const what = sub.type === "EditRecipe" ? `an edit to "${titleOf(sub)}"` : `"${titleOf(sub)}"`;
  const who = sub.submitterUserId ? `${sub.submitterName} (editor)` : sub.submitterName;
  const text = `New recipe ${sub.type === "EditRecipe" ? "edit" : "suggestion"} from ${who}: ${what}\nReview it: ${appUrl}/admin/review/${id}`;
  const res = await send(null, text);
  console.log(JSON.stringify({ evt: "notify.submission", submissionId: id, ok: res.ok, sent: res.ok && res.sent, error: res.ok ? undefined : res.error }));
  return res;
}

async function tellSubmitter(sub: Submission, by: SessionUser, mailer: Mailer, subject: string, text: string) {
  if (!sub.submitterEmail || sub.submitterUserId === by.id) return;
  try {
    await mailer({ to: sub.submitterEmail, subject, text });
  } catch (e) {
    console.error(JSON.stringify({ evt: "mail.decision_failed", submissionId: sub.id, message: (e as Error).message }));
  }
}

async function loadOpen(db: PrismaClient, id: string) {
  const sub = await db.submission.findUnique({ where: { id } });
  if (!sub) throw new SubmissionError("Not found", 404);
  if (sub.status !== "Pending") throw new SubmissionError(`This submission is already ${sub.status.toLowerCase()}.`, 409);
  return sub;
}

/** Approve (or approve with changes, when the Owner edited the draft first). */
export async function approveSubmission(db: PrismaClient, id: string, owner: SessionUser, draft: Draft, mailer: Mailer, appUrl: string): Promise<PublishResult> {
  ownerOnly(owner);
  const sub = await loadOpen(db, id);
  const submitted = DraftSchema.safeParse(sub.proposed);
  const d = DraftSchema.parse(draft);
  const withChanges = submitted.success && JSON.stringify(submitted.data.recipe) !== JSON.stringify(d.recipe);
  const res = await publishSubmission(db, id, owner, d, { withChanges });
  if (res.status === "published") {
    const title = d.recipe.title.trim();
    await tellSubmitter(
      sub,
      owner,
      mailer,
      sub.type === "EditRecipe" ? `Your edit to ${title} was added` : `${title} was added to Pantry`,
      `Thanks for ${sub.type === "EditRecipe" ? "the edit" : "the recipe"}! ${withChanges ? "It was added with a few changes." : "It was added."}\n\n${appUrl}/r/${res.recipeId}`,
    );
  }
  return res;
}

export async function declineSubmission(db: PrismaClient, id: string, owner: SessionUser, note: string | null, mailer: Mailer) {
  ownerOnly(owner);
  const sub = await loadOpen(db, id);
  const reviewerNote = note?.trim().slice(0, 2000) || null;
  await db.submission.update({ where: { id }, data: { status: "Declined", reviewerNote, decidedById: owner.id, decidedAt: new Date(), submittedForReview: false } });
  await tellSubmitter(sub, owner, mailer, `About your suggestion: ${titleOf(sub)}`, `Thanks for sending "${titleOf(sub)}". It won't be added this time.${reviewerNote ? `\n\nNote from Cole: ${reviewerNote}` : ""}`);
}

export async function requestChanges(db: PrismaClient, id: string, owner: SessionUser, note: string, mailer: Mailer, appUrl: string) {
  ownerOnly(owner);
  const reviewerNote = note.trim().slice(0, 2000);
  if (!reviewerNote) throw new SubmissionError("Say what should change.");
  const sub = await loadOpen(db, id);
  await db.submission.update({ where: { id }, data: { status: "ChangesRequested", reviewerNote, decidedById: owner.id, decidedAt: new Date(), submittedForReview: false } });
  let link: string;
  if (sub.submitterUserId) link = `${appUrl}/admin/review/${id}`;
  else link = `${appUrl}/api/suggest/${id}/claim?key=${encodeURIComponent(await addSuggesterKey(db, id))}`;
  await tellSubmitter(sub, owner, mailer, `Changes requested: ${titleOf(sub)}`, `Cole looked at "${titleOf(sub)}" and asked for a change:\n\n${reviewerNote}\n\nMake the change and send it again:\n${link}`);
}

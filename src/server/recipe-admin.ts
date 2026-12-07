/**
 * Editing, status changes and restore — all through saveRecipe(), so every
 * change writes a RecipeRevision.
 * Owner: any recipe. Editor: recipes they created. Restore/status: Owner only.
 */
import type { PrismaClient, RecipeStatus } from "@prisma/client";
import { draftToSnapshot, DraftRecipeSchema, type DraftRecipe } from "../lib/recipe/draft";
import { RecipeSnapshotSchema } from "../lib/recipe/schema";
import type { SessionUser } from "./auth";
import { getRecipe, saveRecipe } from "./recipes";
import { SubmissionError } from "./submissions";

export async function canEdit(db: PrismaClient, viewer: SessionUser, recipeId: string) {
  if (viewer.role === "Owner") return true;
  const r = await db.recipe.findUnique({ where: { id: recipeId }, select: { createdById: true } });
  return !!r && r.createdById === viewer.id;
}

export async function updateRecipe(db: PrismaClient, viewer: SessionUser, recipeId: string, draft: DraftRecipe, reason?: string) {
  if (!(await canEdit(db, viewer, recipeId))) throw new SubmissionError("You can only edit recipes you added.", 403);
  const current = await getRecipe(db, recipeId);
  if (!current) throw new SubmissionError("Not found", 404);
  const d = DraftRecipeSchema.parse(draft);
  const built = draftToSnapshot(d, { id: recipeId, position: current.position, status: current.status });
  if (!built.ok) return { ok: false as const, problems: built.problems };
  const [cat, icon] = await Promise.all([db.category.findUnique({ where: { id: d.categoryId } }), db.icon.findUnique({ where: { id: d.icon } })]);
  if (!cat || !icon) return { ok: false as const, problems: ["Pick a category and an icon."] };
  if (JSON.stringify(built.snapshot) === JSON.stringify(current)) return { ok: true as const, changed: false };
  await saveRecipe(db, built.snapshot, { authorId: viewer.id, reason: reason?.trim() || `Edited by ${viewer.name || viewer.email}` });
  return { ok: true as const, changed: true };
}

export async function setRecipeStatus(db: PrismaClient, viewer: SessionUser, recipeId: string, status: RecipeStatus) {
  if (viewer.role !== "Owner") throw new SubmissionError("Only the owner can do that.", 403);
  const current = await getRecipe(db, recipeId);
  if (!current) throw new SubmissionError("Not found", 404);
  if (current.status === status) return;
  await saveRecipe(db, { ...current, status }, { authorId: viewer.id, reason: `Status changed to ${status}` });
}

export async function listRevisions(db: PrismaClient, recipeId: string) {
  const revs = await db.recipeRevision.findMany({ where: { recipeId }, orderBy: { createdAt: "desc" } });
  const authors = await db.user.findMany({ where: { id: { in: revs.map((r) => r.authorId).filter((x): x is string => !!x) } } });
  const nameOf = (id: string | null) => (id ? (authors.find((a) => a.id === id)?.name ?? authors.find((a) => a.id === id)?.email ?? "Unknown") : "System");
  return revs.map((r) => ({ id: r.id, createdAt: r.createdAt.toISOString(), reason: r.reason, author: nameOf(r.authorId), snapshot: RecipeSnapshotSchema.parse(r.snapshot) }));
}

export async function restoreRevision(db: PrismaClient, viewer: SessionUser, recipeId: string, revisionId: string) {
  if (viewer.role !== "Owner") throw new SubmissionError("Only the owner can restore versions.", 403);
  const rev = await db.recipeRevision.findFirst({ where: { id: revisionId, recipeId } });
  if (!rev) throw new SubmissionError("Version not found", 404);
  const snap = RecipeSnapshotSchema.parse(rev.snapshot);
  const when = rev.createdAt.toISOString().slice(0, 16).replace("T", " ");
  await saveRecipe(db, snap, { authorId: viewer.id, reason: `Restored version from ${when} UTC` });
}

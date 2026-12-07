/**
 * Who may see a stored original: anyone if it belongs to a Published recipe;
 * otherwise the Owner, or the Editor who submitted it / created the recipe.
 */
import type { Media, PrismaClient } from "@prisma/client";
import type { Viewer } from "./owner";

export async function canViewMedia(db: PrismaClient, m: Media, viewer: Viewer): Promise<{ ok: boolean; isPublic: boolean }> {
  const recipe = m.recipeId ? await db.recipe.findUnique({ where: { id: m.recipeId }, select: { status: true, createdById: true } }) : null;
  if (recipe?.status === "Published") return { ok: true, isPublic: true };
  if (!viewer.user) return { ok: false, isPublic: false };
  if (viewer.role === "Owner") return { ok: true, isPublic: false };
  if (recipe && recipe.createdById === viewer.user.id) return { ok: true, isPublic: false };
  if (m.submissionId) {
    const sub = await db.submission.findUnique({ where: { id: m.submissionId }, select: { submitterUserId: true } });
    if (sub?.submitterUserId === viewer.user.id) return { ok: true, isPublic: false };
  }
  return { ok: false, isPublic: false };
}

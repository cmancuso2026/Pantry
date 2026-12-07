/** Saved views and tags (Owner-managed). Tags are labels, not recipe content: no revision. */
import { Prisma, type PrismaClient } from "@prisma/client";
import { slugify } from "../lib/recipe/draft";
import { ViewFilterSchema, ViewInputSchema, ViewOptionsSchema, type ViewConfig, type ViewInput } from "../lib/views";
import type { SessionUser } from "./auth";
import { SubmissionError } from "./submissions";

const ownerOnly = (v: SessionUser) => {
  if (v.role !== "Owner") throw new SubmissionError("Only the owner can manage views and tags.", 403);
};

const RESERVED = new Set(["admin", "api", "new"]);

export async function listViews(db: PrismaClient): Promise<ViewConfig[]> {
  const rows = await db.displayView.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  return rows.map((v) => ({
    id: v.id,
    name: v.name,
    slug: v.slug,
    layout: v.layout,
    filter: ViewFilterSchema.parse(v.filter ?? {}),
    sort: (["collection", "title", "time", "newest"].includes(v.sort) ? v.sort : "collection") as ViewConfig["sort"],
    options: ViewOptionsSchema.parse(v.options ?? {}),
    accent: (v.accent as ViewConfig["accent"]) ?? null,
    isDefault: v.isDefault,
    position: v.position,
  }));
}

export async function saveView(db: PrismaClient, by: SessionUser, id: string | null, raw: ViewInput): Promise<string> {
  ownerOnly(by);
  const input = ViewInputSchema.parse(raw);
  if (RESERVED.has(input.slug)) throw new SubmissionError("That address is reserved. Pick another.");
  const data = {
    name: input.name,
    slug: input.slug,
    layout: input.layout,
    filter: input.filter as unknown as Prisma.InputJsonValue,
    sort: input.sort,
    options: input.options as unknown as Prisma.InputJsonValue,
    accent: input.accent,
    isDefault: input.isDefault,
  };
  try {
    return await db.$transaction(async (tx) => {
      if (input.isDefault) await tx.displayView.updateMany({ where: id ? { id: { not: id } } : {}, data: { isDefault: false } });
      if (id) {
        await tx.displayView.update({ where: { id }, data });
        return id;
      }
      const max = await tx.displayView.aggregate({ _max: { position: true } });
      return (await tx.displayView.create({ data: { ...data, position: (max._max.position ?? -1) + 1 } })).id;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new SubmissionError("Another view already uses that address.", 409);
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") throw new SubmissionError("Not found", 404);
    throw e;
  }
}

export async function deleteView(db: PrismaClient, by: SessionUser, id: string) {
  ownerOnly(by);
  await db.displayView.deleteMany({ where: { id } });
}

export async function moveView(db: PrismaClient, by: SessionUser, id: string, dir: -1 | 1) {
  ownerOnly(by);
  const views = await listViews(db);
  const i = views.findIndex((v) => v.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= views.length) return;
  [views[i], views[j]] = [views[j]!, views[i]!];
  await db.$transaction(views.map((v, k) => db.displayView.update({ where: { id: v.id }, data: { position: k } })));
}

export async function listTags(db: PrismaClient) {
  return db.tag.findMany({ orderBy: [{ position: "asc" }, { label: "asc" }], include: { _count: { select: { recipes: true } } } });
}

export async function createTag(db: PrismaClient, by: SessionUser, label: string) {
  ownerOnly(by);
  const clean = label.trim().slice(0, 40);
  if (!clean) throw new SubmissionError("Name the tag.");
  const id = slugify(clean);
  if (await db.tag.findUnique({ where: { id } })) throw new SubmissionError("That tag already exists.", 409);
  const max = await db.tag.aggregate({ _max: { position: true } });
  return db.tag.create({ data: { id, label: clean, position: (max._max.position ?? -1) + 1 } });
}

export async function deleteTag(db: PrismaClient, by: SessionUser, id: string) {
  ownerOnly(by);
  await db.tag.deleteMany({ where: { id } });
}

export async function setRecipeTags(db: PrismaClient, by: SessionUser, recipeId: string, tagIds: string[]) {
  ownerOnly(by);
  const valid = (await db.tag.findMany({ where: { id: { in: tagIds } }, select: { id: true } })).map((t) => t.id);
  await db.$transaction([db.recipeTag.deleteMany({ where: { recipeId } }), db.recipeTag.createMany({ data: valid.map((tagId) => ({ recipeId, tagId })) })]);
  return valid;
}

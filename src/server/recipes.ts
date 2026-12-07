/**
 * Recipe persistence. `saveRecipe` is the ONE function that writes recipe
 * content; it always writes a RecipeRevision in the same transaction.
 * (No "server-only" import so the seed script and tests can use it; the
 * PrismaClient is passed in.)
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { RecipeSnapshotSchema, type RecipeSnapshot } from "../lib/recipe/schema";

export interface SaveOptions {
  authorId?: string | null;
  reason?: string | null;
}

export async function saveRecipe(db: PrismaClient, input: RecipeSnapshot, opts: SaveOptions = {}): Promise<RecipeSnapshot> {
  const s = RecipeSnapshotSchema.parse(input);
  await db.$transaction(async (tx) => {
    const data = {
      title: s.title,
      description: s.description,
      icon: s.icon,
      categoryId: s.categoryId,
      serves: s.serves,
      time: s.time,
      extra: s.extra,
      notes: s.notes,
      sourceLabel: s.sourceLabel,
      sourceUrl: s.sourceUrl,
      status: s.status,
      position: s.position,
    };
    const existing = await tx.recipe.findUnique({ where: { id: s.id }, select: { id: true } });
    if (existing) {
      await tx.recipe.update({ where: { id: s.id }, data });
      await tx.ingredientGroup.deleteMany({ where: { recipeId: s.id } });
      await tx.step.deleteMany({ where: { recipeId: s.id } });
    } else {
      await tx.recipe.create({ data: { id: s.id, ...data, createdById: opts.authorId ?? null } });
    }
    for (const [gi, g] of s.groups.entries()) {
      await tx.ingredientGroup.create({
        data: {
          recipeId: s.id,
          name: g.name,
          position: gi,
          ingredients: {
            create: g.ingredients.map((ing, ii) => ({
              position: ii,
              displayText: ing.displayText,
              shopping: {
                create: ing.shopping.map((l, li) => ({
                  position: li,
                  storeCategory: l.storeCategory,
                  item: l.item,
                  qty: l.qty === null ? null : new Prisma.Decimal(String(l.qty)),
                  unit: l.unit,
                })),
              },
            })),
          },
        },
      });
    }
    if (s.steps.length) {
      await tx.step.createMany({
        data: s.steps.map((st, i) => ({ recipeId: s.id, position: i, subtitle: st.subtitle, text: st.text, timer: st.timer })),
      });
    }
    await tx.recipeRevision.create({
      data: {
        recipeId: s.id,
        snapshot: s as unknown as Prisma.InputJsonValue,
        authorId: opts.authorId ?? null,
        reason: opts.reason ?? null,
      },
    });
  });
  return s;
}

const recipeInclude = {
  groups: {
    orderBy: { position: "asc" },
    include: { ingredients: { orderBy: { position: "asc" }, include: { shopping: { orderBy: { position: "asc" } } } } },
  },
  steps: { orderBy: { position: "asc" } },
} satisfies Prisma.RecipeInclude;

type RecipeRow = Prisma.RecipeGetPayload<{ include: typeof recipeInclude }>;

function toSnapshot(r: RecipeRow): RecipeSnapshot {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    icon: r.icon,
    categoryId: r.categoryId,
    serves: r.serves,
    time: r.time,
    extra: r.extra,
    notes: r.notes,
    sourceLabel: r.sourceLabel,
    sourceUrl: r.sourceUrl,
    status: r.status,
    position: r.position,
    groups: r.groups.map((g) => ({
      name: g.name,
      ingredients: g.ingredients.map((ing) => ({
        displayText: ing.displayText,
        shopping: ing.shopping.map((l) => ({
          storeCategory: l.storeCategory,
          item: l.item,
          qty: l.qty === null ? null : l.qty.toNumber(),
          unit: l.unit,
        })),
      })),
    })),
    steps: r.steps.map((st) => ({ subtitle: st.subtitle, text: st.text, timer: st.timer })),
  };
}

/** Recipes in display order: category order, then position (matches the legacy sort). */
export async function listRecipes(
  db: PrismaClient,
  opts: { status?: RecipeSnapshot["status"][] } = {},
): Promise<RecipeSnapshot[]> {
  const rows = await db.recipe.findMany({
    where: { status: { in: opts.status ?? ["Published"] } },
    include: recipeInclude,
    orderBy: [{ category: { position: "asc" } }, { position: "asc" }],
  });
  return rows.map(toSnapshot);
}

export async function getRecipe(db: PrismaClient, id: string): Promise<RecipeSnapshot | null> {
  const r = await db.recipe.findUnique({ where: { id }, include: recipeInclude });
  return r ? toSnapshot(r) : null;
}

import "server-only";
import { unstable_cache } from "next/cache";
import { prisma } from "./db";
import { listRecipes } from "./recipes";
import { getHousehold } from "./household";
import { listViews } from "./views";
import type { AppData } from "@/lib/types";

export const DATA_TAG = "pantry-data";

async function loadAppData(): Promise<AppData> {
    const [recipes, categories, storeCategories, icons, household, media, tags, recipeTags, views] = await Promise.all([
      listRecipes(prisma),
      prisma.category.findMany({ orderBy: { position: "asc" } }),
      prisma.storeCategory.findMany({ orderBy: { position: "asc" } }),
      prisma.icon.findMany(),
      getHousehold(prisma),
      prisma.media.findMany({
        where: { kind: "source", recipe: { status: "Published" } },
        orderBy: [{ recipeId: "asc" }, { position: "asc" }],
        select: { id: true, recipeId: true, width: true, height: true },
      }),
      prisma.tag.findMany({ orderBy: [{ position: "asc" }, { label: "asc" }], select: { id: true, label: true } }),
      prisma.recipeTag.findMany(),
      listViews(prisma),
    ]);
    const byRecipe: AppData["recipeTags"] = {};
    for (const t of recipeTags) (byRecipe[t.recipeId] ??= []).push(t.tagId);
    const originals: AppData["originals"] = {};
    for (const m of media) (originals[m.recipeId!] ??= []).push({ id: m.id, width: m.width, height: m.height });
    return {
      recipes,
      categories,
      storeCategories,
      icons: Object.fromEntries(icons.map((i) => [i.id, i.svg])),
      household: household.items,
      reminder: household.reminder,
      originals,
      tags,
      recipeTags: byRecipe,
      views,
    };
}

/** Cached for everyone in production; per visitor (no shared cache) in the demo. */
export const getAppData: () => Promise<AppData> =
  process.env.DEMO_MODE === "true" ? loadAppData : unstable_cache(loadAppData, ["app-data-v3"], { revalidate: 300, tags: [DATA_TAG] });

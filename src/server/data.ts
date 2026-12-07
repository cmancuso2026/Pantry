import "server-only";
import { unstable_cache } from "next/cache";
import { prisma } from "./db";
import { listRecipes } from "./recipes";
import { getHousehold } from "./household";
import type { AppData } from "@/lib/types";

export const DATA_TAG = "pantry-data";

export const getAppData = unstable_cache(
  async (): Promise<AppData> => {
    const [recipes, categories, storeCategories, icons, household, media] = await Promise.all([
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
    ]);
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
    };
  },
  ["app-data-v2"],
  { revalidate: 300, tags: [DATA_TAG] },
);

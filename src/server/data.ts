import "server-only";
import { unstable_cache } from "next/cache";
import { prisma } from "./db";
import { listRecipes } from "./recipes";
import { getHousehold } from "./household";
import type { AppData } from "@/lib/types";

export const DATA_TAG = "pantry-data";

export const getAppData = unstable_cache(
  async (): Promise<AppData> => {
    const [recipes, categories, storeCategories, icons, household] = await Promise.all([
      listRecipes(prisma),
      prisma.category.findMany({ orderBy: { position: "asc" } }),
      prisma.storeCategory.findMany({ orderBy: { position: "asc" } }),
      prisma.icon.findMany(),
      getHousehold(prisma),
    ]);
    return {
      recipes,
      categories,
      storeCategories,
      icons: Object.fromEntries(icons.map((i) => [i.id, i.svg])),
      household: household.items,
      reminder: household.reminder,
    };
  },
  ["app-data-v1"],
  { revalidate: 300, tags: [DATA_TAG] },
);

/**
 * Seeds the database from prisma/seed/recipes.json (the reviewed source of truth).
 * Idempotent: recipes that already exist are left untouched (so edits made in the
 * app are never overwritten); reference data (categories, store sections, icons)
 * is upserted. Each newly imported recipe gets the initial revision
 * "Imported from legacy flipbook".
 */
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { SeedFileSchema } from "../src/lib/recipe/schema";
import { saveRecipe } from "../src/server/recipes";

export const IMPORT_REASON = "Imported from legacy flipbook";
const SEED_PATH = path.resolve(import.meta.dirname, "seed/recipes.json");

export async function seedDatabase(db = new PrismaClient(), opts: { log?: boolean } = {}) {
  const file = SeedFileSchema.parse(JSON.parse(fs.readFileSync(SEED_PATH, "utf8")));
  const log = opts.log ?? true;
  try {
    for (const c of file.categories) {
      await db.category.upsert({ where: { id: c.id }, create: c, update: { label: c.label, icon: c.icon, position: c.position } });
    }
    for (const c of file.storeCategories) {
      await db.storeCategory.upsert({ where: { id: c.id }, create: c, update: { label: c.label, position: c.position } });
    }
    for (const [id, svg] of Object.entries(file.icons)) {
      await db.icon.upsert({ where: { id }, create: { id, svg }, update: { svg } });
    }
    let created = 0;
    for (const r of file.recipes) {
      const exists = await db.recipe.findUnique({ where: { id: r.id }, select: { id: true } });
      if (exists) continue;
      await saveRecipe(db, r, { reason: IMPORT_REASON });
      created++;
    }
    if ((await db.householdItem.count()) === 0) {
      await db.householdItem.createMany({ data: file.household.items.map((x, i) => ({ ...x, position: i })) });
    }
    const rem = file.household.reminder;
    await db.reminder.upsert({
      where: { id: "household" },
      create: { id: "household", repeat: rem.repeat, day: rem.day, time: rem.time, enabled: rem.enabled, tz: process.env.APP_TIMEZONE || "America/New_York" },
      update: {},
    });
    if (log) console.log(`Seed complete: ${created} recipes imported, ${file.recipes.length - created} already present.`);
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  seedDatabase().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

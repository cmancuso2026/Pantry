/**
 * Phase 1 migration (SPEC §5): legacy/recipe-flipbook.html → prisma/seed/recipes.json
 *
 *   npm run migrate:legacy            # write recipes.json (refuses to change a reviewed file)
 *   npm run migrate:legacy -- --force # overwrite even if it differs
 *   npm run migrate:legacy -- --seed  # also seed the database from it
 *
 * Recipe content is evaluated from the legacy file, never retyped.
 */
import fs from "node:fs";
import path from "node:path";
import { loadLegacy } from "./lib/legacy-extract";
import { legacyToSnapshot } from "../src/lib/legacy/convert";
import { HOUSEHOLD_GROUPS, SeedFileSchema, type SeedFile } from "../src/lib/recipe/schema";

const ROOT = path.resolve(import.meta.dirname, "..");
export const LEGACY_PATH = path.join(ROOT, "legacy/recipe-flipbook.html");
export const SEED_PATH = path.join(ROOT, "prisma/seed/recipes.json");

export function buildSeedFile(legacyPath = LEGACY_PATH): SeedFile {
  const L = loadLegacy(legacyPath);
  const knownCats = new Set(L.RCATS.map(([id]) => id));
  const recipes = L.RECIPES.map((r, i) => {
    const categoryId = L.CAT_OF[r.id];
    if (!categoryId || !knownCats.has(categoryId)) {
      throw new Error(`Recipe "${r.id}" has no category in CAT_OF; refusing to guess.`);
    }
    return legacyToSnapshot(r, categoryId, i);
  });
  const file: SeedFile = {
    generatedFrom: "legacy/recipe-flipbook.html",
    categories: L.RCATS.map(([id, label, icon], position) => ({ id, label, icon, position })),
    storeCategories: L.CATS.map(([id, label], position) => ({ id, label, position })),
    icons: L.ICONS,
    household: {
      items: L.REM_DEFAULT.items.map((x) => ({
        name: x.name,
        group: (HOUSEHOLD_GROUPS as readonly string[]).includes(x.group) ? (x.group as SeedFile["household"]["items"][number]["group"]) : "Other",
      })),
      reminder: {
        repeat: L.REM_DEFAULT.repeat,
        day: L.REM_DEFAULT.day,
        time: L.REM_DEFAULT.time,
        enabled: L.REM_DEFAULT.enabled,
      },
    },
    recipes,
  };
  return SeedFileSchema.parse(file);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const file = buildSeedFile();
  const json = JSON.stringify(file, null, 2) + "\n";
  fs.mkdirSync(path.dirname(SEED_PATH), { recursive: true });
  if (fs.existsSync(SEED_PATH) && fs.readFileSync(SEED_PATH, "utf8") !== json && !args.has("--force")) {
    console.error(
      `${path.relative(ROOT, SEED_PATH)} exists and differs from a fresh migration.\n` +
        "It is the reviewed source of truth; re-run with --force only if you mean to replace it.",
    );
    process.exit(1);
  }
  fs.writeFileSync(SEED_PATH, json);
  console.log(`Wrote ${file.recipes.length} recipes to ${path.relative(ROOT, SEED_PATH)}`);
  if (args.has("--seed")) {
    const { seedDatabase } = await import("../prisma/seed");
    await seedDatabase();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

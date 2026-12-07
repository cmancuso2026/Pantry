/**
 * SPEC §5 migration acceptance tests. The legacy page is evaluated live (vm
 * sandbox) and compared with the committed seed file and with the database.
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadLegacy, type LegacyData } from "../scripts/lib/legacy-extract";
import { buildSeedFile } from "../scripts/migrate-legacy";
import { IMPORT_REASON, seedDatabase } from "../prisma/seed";
import { formatAmount, parseAmount, snapshotToLegacy } from "../src/lib/legacy/convert";
import { SeedFileSchema, type RecipeSnapshot } from "../src/lib/recipe/schema";
import { listRecipes } from "../src/server/recipes";
import { LEGACY, ROOT, testDb, wipe } from "./helpers";

const db = testDb();
let legacy: LegacyData;
let fromDb: RecipeSnapshot[];

/** Legacy → comparable form: serves as string, amounts re-formatted via qty/unit. */
function normalizeLegacy(r: LegacyData["RECIPES"][number]) {
  const norm = (a: string) => {
    const { qty, unit } = parseAmount(a);
    return formatAmount(qty, unit);
  };
  return {
    ...r,
    serves: r.serves === null ? null : String(r.serves),
    groups: r.groups.map(([name, items]) => [
      name,
      items.map((it) => {
        if (!Array.isArray(it) || it[1] === "skip") return it;
        if (Array.isArray(it[1])) return [it[0], it[1].map(([c, n, a]) => [c, n, norm(a)])];
        return [it[0], it[1], it[2], norm(it[3] as string)];
      }),
    ]),
  };
}

const byId = (list: RecipeSnapshot[], id: string) => {
  const r = list.find((x) => x.id === id);
  if (!r) throw new Error(`missing ${id}`);
  return r;
};
const allIngredients = (r: RecipeSnapshot) => r.groups.flatMap((g) => g.ingredients);
const ingText = (r: RecipeSnapshot) => allIngredients(r).map((i) => i.displayText);

beforeAll(async () => {
  legacy = loadLegacy(LEGACY);
  await wipe(db);
  await seedDatabase(testDb(), { log: false });
  fromDb = await listRecipes(db);
});
afterAll(async () => {
  await db.$disconnect();
});

describe("seed file", () => {
  it("committed prisma/seed/recipes.json equals a fresh migration of the legacy file", () => {
    const committed = SeedFileSchema.parse(JSON.parse(fs.readFileSync(path.join(ROOT, "prisma/seed/recipes.json"), "utf8")));
    expect(committed).toEqual(buildSeedFile(LEGACY));
  });
});

describe("migration", () => {
  it("imports exactly 16 recipes with the legacy id set", () => {
    expect(legacy.RECIPES).toHaveLength(16);
    expect(fromDb).toHaveLength(16);
    expect(new Set(fromDb.map((r) => r.id))).toEqual(new Set(legacy.RECIPES.map((r) => r.id)));
  });

  it("keeps the legacy display order (category order, then original order)", () => {
    const catPos = (k: string) => legacy.RCATS.findIndex((c) => c[0] === k);
    const legacyOrder = [...legacy.RECIPES]
      .map((r, i) => ({ id: r.id, c: catPos(legacy.CAT_OF[r.id]!), i }))
      .sort((a, b) => a.c - b.c || a.i - b.i)
      .map((x) => x.id);
    expect(fromDb.map((r) => r.id)).toEqual(legacyOrder);
  });

  it("assigns categories from CAT_OF", () => {
    for (const r of fromDb) expect(r.categoryId).toBe(legacy.CAT_OF[r.id]);
  });

  for (const id of [
    "burgers", "trout", "chicken-rice-beans", "korean-beef", "etouffee", "arroz-con-pollo", "marry-me", "meatballs",
    "pot-roast", "salmon-teriyaki", "lemon-pepper-wings", "seafood-casserole", "reverse-sear-steak",
    "garlic-butter-shrimp-pasta", "gumbo", "chicken-potatoes",
  ]) {
    it(`${id}: every field matches the legacy file`, () => {
      const L = legacy.RECIPES.find((r) => r.id === id)!;
      const r = byId(fromDb, id);
      expect(r.title).toBe(L.title);
      expect(r.description).toBe(L.desc);
      expect(r.icon).toBe(L.icon);
      expect(r.serves).toBe(L.serves === null ? null : String(L.serves));
      expect(r.time).toBe(L.time);
      expect(r.extra).toBe(L.extra ?? null);
      expect(r.groups.map((g) => g.name)).toEqual(L.groups.map(([n]) => n));
      expect(ingText(r)).toEqual(L.groups.flatMap(([, items]) => items.map((it) => (Array.isArray(it) ? it[0] : it))));
      expect(r.steps).toHaveLength(L.steps.length);
      L.steps.forEach((s, i) => {
        const body = Array.isArray(s) ? s[0] : s;
        const timer = Array.isArray(s) ? s[1] : null;
        expect(r.steps[i]!.text).toBe(typeof body === "string" ? body : body.text);
        expect(r.steps[i]!.subtitle).toBe(typeof body === "string" ? null : body.sub);
        expect(r.steps[i]!.timer).toBe(timer);
      });
      expect(r.notes).toEqual(L.notes);
      expect(r.sourceLabel).toBe(L.source);
    });
  }

  it("round-trip: rebuilding the legacy-shaped object from the DB deep-equals the original", () => {
    for (const L of legacy.RECIPES) {
      expect(snapshotToLegacy(byId(fromDb, L.id))).toEqual(normalizeLegacy(L));
    }
  });

  it("writes an initial revision per recipe with the import reason", async () => {
    const revs = await db.recipeRevision.findMany();
    expect(revs).toHaveLength(16);
    expect(new Set(revs.map((r) => r.recipeId)).size).toBe(16);
    for (const rev of revs) expect(rev.reason).toBe(IMPORT_REASON);
    const burgers = revs.find((r) => r.recipeId === "burgers")!;
    expect(burgers.snapshot).toEqual(byId(fromDb, "burgers"));
  });

  it("re-seeding is idempotent and does not overwrite existing recipes", async () => {
    await seedDatabase(testDb(), { log: false });
    expect(await db.recipe.count()).toBe(16);
    expect(await db.recipeRevision.count()).toBe(16);
  });

  it("carries over categories, store sections, icons, and household defaults", async () => {
    expect((await db.category.findMany({ orderBy: { position: "asc" } })).map((c) => [c.id, c.label, c.icon])).toEqual(legacy.RCATS);
    expect((await db.storeCategory.findMany({ orderBy: { position: "asc" } })).map((c) => [c.id, c.label])).toEqual(legacy.CATS);
    const icons = Object.fromEntries((await db.icon.findMany()).map((i) => [i.id, i.svg]));
    expect(icons).toEqual(legacy.ICONS);
    const hh = await db.shopItem.findMany({ orderBy: { position: "asc" } });
    expect(hh.map((h) => ({ name: h.name, group: h.section.replace(/^hh:/, "") }))).toEqual(legacy.REM_DEFAULT.items);
    expect(hh.every((h) => h.section.startsWith("hh:"))).toBe(true);
    expect(hh.map((h) => h.name)).toEqual(["Toilet paper", "Paper towels"]);
  });
});

describe("amount parsing", () => {
  it.each([
    ["0.5 tsp", 0.5, "tsp"],
    ["3 cup cooked", 3, "cup cooked"],
    ["3", 3, null],
    ["", null, null],
    ["4 tbsp minced", 4, "tbsp minced"],
    ["1.5", 1.5, null],
  ])("%j → qty %s, unit %s", (amt, qty, unit) => {
    expect(parseAmount(amt)).toEqual({ qty, unit });
  });
});

describe("spot checks (fixed formulations)", () => {
  it("Homemade Beef Burgers: 2 lbs 80/20 beef, 1 egg, ¼ cup plain breadcrumbs, 1 tbsp Worcestershire, serves 5", () => {
    const r = byId(fromDb, "burgers");
    expect(r.title).toBe("Homemade Beef Burgers");
    expect(r.serves).toBe("5");
    const ings = allIngredients(r);
    const has = (text: string) => ings.find((i) => i.displayText === text);
    expect(has("2 lbs ground beef (80/20 blend)")?.shopping).toEqual([{ storeCategory: "meat", item: "Ground beef (80/20)", qty: 2, unit: "lb" }]);
    expect(has("1 large egg")?.shopping[0]).toMatchObject({ item: "Eggs", qty: 1 });
    expect(has("¼ cup plain breadcrumbs")?.shopping[0]).toMatchObject({ qty: 0.25, unit: "cup" });
    expect(has("1 tbsp Worcestershire sauce")?.shopping[0]).toMatchObject({ qty: 1, unit: "tbsp" });
  });

  it("Arroz con Pollo: ghee (not olive oil), broth mixed with bouillon, 425°F oven", () => {
    const r = byId(fromDb, "arroz-con-pollo");
    const texts = ingText(r);
    expect(texts).toContain("Ghee");
    expect(texts.join(" ").toLowerCase()).not.toContain("olive oil");
    const broth = allIngredients(r).find((i) => i.displayText === "1 cup chicken broth mixed with chicken bouillon");
    expect(broth?.shopping.map((l) => l.item)).toEqual(["Chicken broth", "Chicken bouillon"]);
    expect(r.extra).toBe("425°F oven");
    expect(r.steps[0]!.text).toContain("425°F");
  });

  it("Marry Me Chicken Pasta: 6 thighs, serves 8", () => {
    const r = byId(fromDb, "marry-me");
    expect(r.serves).toBe("8");
    const thighs = allIngredients(r).find((i) => i.displayText.includes("chicken thighs"));
    expect(thighs?.displayText.startsWith("6 ")).toBe(true);
    expect(thighs?.shopping[0]).toMatchObject({ item: "Chicken thighs", qty: 6 });
  });

  it("Classic Red Wine Pot Roast: 2 tbsp ketchup (no tomato paste), 1 lb cremini, 2 rosemary sprigs, 300°F, 3.5 lb chuck, serves 6", () => {
    const r = byId(fromDb, "pot-roast");
    expect(r.title).toBe("Classic Red Wine Pot Roast");
    expect(r.serves).toBe("6");
    const ings = allIngredients(r);
    const texts = ings.map((i) => i.displayText);
    expect(texts).toContain("2 tbsp ketchup");
    expect(texts.join(" ").toLowerCase()).not.toContain("tomato paste");
    expect(texts.some((t) => t.startsWith("1 lb cremini"))).toBe(true);
    expect(texts.some((t) => t.startsWith("2 fresh rosemary sprigs"))).toBe(true);
    expect(texts.some((t) => t.startsWith("3.5 lb boneless beef chuck"))).toBe(true);
    expect(r.extra).toContain("300°F");
    expect(ings.flatMap((i) => i.shopping).find((l) => l.item === "Beef chuck roast")).toMatchObject({ qty: 3.5, unit: "lb" });
  });
});

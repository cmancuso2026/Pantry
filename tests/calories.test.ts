/** Calorie estimates: stored apart from recipes, redone only when servings or ingredients change. */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { basisOf, caloriesFor, fillCalories, type Estimator } from "../src/server/calories";
import { listRecipes, getRecipe } from "../src/server/recipes";
import { seedDatabase } from "../prisma/seed";
import { stepFactor, servingsLabel } from "../src/lib/shopping";
import { testDb, wipe } from "./helpers";

describe("servings steps", () => {
  it("go one serving at a time for a single number", () => {
    expect(stepFactor("5", 1, 1)).toBe(6 / 5);
    expect(stepFactor("5", 1, -1)).toBe(4 / 5);
    expect(stepFactor("1", 1, -1)).toBeNull();
  });
  it("go through multipliers for a range or no servings, and label the range", () => {
    expect(stepFactor("3–4", 1, 1)).toBe(1.5);
    expect(stepFactor("3–4", 0.5, -1)).toBeNull();
    expect(stepFactor(null, 10, 1)).toBeNull();
    expect(servingsLabel("3–4", 2)).toBe("serves 6–8");
    expect(servingsLabel(null, 1.5)).toBe("1½×");
  });
});

describe("calorie estimates", () => {
  const db = testDb();
  beforeEach(async () => {
    await wipe(db);
    await seedDatabase(testDb(), { log: false });
  });
  afterAll(() => db.$disconnect());

  it("estimates each recipe once, and again only when its ingredients or servings change", async () => {
    const estimate = vi.fn<Estimator>(async (r) => ({ caloriesPerServing: r.title.length * 10, model: "fake" }));
    const recipes = await listRecipes(db);
    expect(await fillCalories(db, recipes, estimate)).toBe(recipes.length);
    expect(await fillCalories(db, recipes, estimate)).toBe(0);
    expect(estimate).toHaveBeenCalledTimes(recipes.length);

    const burgers = (await getRecipe(db, "burgers"))!;
    const changed = { ...burgers, serves: "6" };
    expect(basisOf(changed)).not.toBe(basisOf(burgers));
    const cal = await caloriesFor(db, [changed, burgers]);
    expect(cal).toEqual({ burgers: burgers.title.length * 10 }); // the changed copy's estimate is stale
    expect(await fillCalories(db, [changed], estimate)).toBe(1);
  });

  it("keeps going when one estimate fails, and never touches the recipe", async () => {
    const recipes = (await listRecipes(db)).slice(0, 3);
    const before = JSON.stringify(await getRecipe(db, recipes[0]!.id));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const estimate: Estimator = async (r) => {
      if (r.id === recipes[0]!.id) throw new Error("bad reply");
      return { caloriesPerServing: 500, model: "fake" };
    };
    expect(await fillCalories(db, recipes, estimate)).toBe(2);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect(JSON.stringify(await getRecipe(db, recipes[0]!.id))).toBe(before);
    expect(Object.keys(await caloriesFor(db, recipes))).toHaveLength(2);
  });
});

import { describe, expect, it } from "vitest";
import seed from "../prisma/seed/recipes.json";
import { snapshotToDraft } from "../src/lib/recipe/draft";
import type { RecipeSnapshot } from "../src/lib/recipe/schema";
import { groupsToText, guessShoppingLine, notesToText, stepsToText, textToGroups, textToNotes, textToSteps } from "../src/lib/recipe/text-edit";

const recipes = (seed as unknown as { recipes: RecipeSnapshot[] }).recipes;
const known = recipes.flatMap((r) => r.groups.flatMap((g) => g.ingredients.flatMap((i) => i.shopping)));

describe("simple editor text ↔ recipe", () => {
  it("gives back every seed recipe exactly when the text isn't changed", () => {
    for (const r of recipes) {
      const d = snapshotToDraft(r);
      const g = textToGroups(groupsToText(d.groups), d.groups, () => {
        throw new Error("no guess for unchanged lines");
      });
      expect(g.groups).toEqual(d.groups);
      expect(g.fresh).toEqual([]);
      expect(textToSteps(stepsToText(d.steps), d.steps)).toEqual(d.steps);
      expect(textToNotes(notesToText(d.notes))).toEqual(d.notes);
    }
  });
  it("keeps shopping lines for untouched lines and guesses only new ones", () => {
    const d = snapshotToDraft(recipes[0]!);
    const text = groupsToText(d.groups) + "\n2 cups jasmine rice";
    const { groups, fresh } = textToGroups(text, d.groups, (l) => guessShoppingLine(l, known));
    expect(fresh).toEqual(["2 cups jasmine rice"]);
    expect(groups.flatMap((g) => g.ingredients).slice(0, -1)).toEqual(d.groups.flatMap((g) => g.ingredients));
    expect(groups.at(-1)!.ingredients.at(-1)!.shopping).toEqual([{ storeCategory: "grains", item: "Jasmine rice", qty: 2, unit: "cup" }]);
  });
  it("reads groups, step headings and timers from the text", () => {
    expect(textToGroups("2 eggs\nSauce:\n1 cup milk", [], () => null, "Main").groups.map((g) => [g.name, g.ingredients.length])).toEqual([
      ["Main", 1],
      ["Sauce", 1],
    ]);
    expect(textToSteps("Sear:\nCook the fish.\nTimer: 3 min\n\nFlip it.", [])).toEqual([
      { subtitle: "Sear", text: "Cook the fish.", timer: "3 min" },
      { subtitle: null, text: "Flip it.", timer: null },
    ]);
  });
  it("guesses a shopping line from the ingredient's own words", () => {
    expect(guessShoppingLine("1 lb boneless chicken thighs, trimmed", known)).toMatchObject({ item: "Chicken thighs", qty: 1, unit: "lb", storeCategory: "meat" });
    expect(guessShoppingLine("1 can (14 oz) diced tomatoes", [])).toEqual({ storeCategory: "canned", item: "Diced tomatoes", qty: 1, unit: "can" });
    expect(guessShoppingLine("2 tbsp olive oil", [])).toEqual({ storeCategory: "oils", item: "Olive oil", qty: 2, unit: "tbsp" });
  });
});

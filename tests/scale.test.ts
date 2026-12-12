/** Recipe card servings scaling: only the leading amount changes; the recipe itself never does. */
import { describe, expect, it } from "vitest";
import { scaleText } from "../src/lib/scale";
import { buildSeedFile } from "../scripts/migrate-legacy";
import { LEGACY } from "./helpers";

describe("scaling an ingredient line", () => {
  it.each([
    ["2 lbs ground beef (80/20 blend)", 2, "4 lbs ground beef (80/20 blend)"],
    ["2 lbs ground beef", 0.5, "1 lb ground beef"],
    ["½ tsp garlic powder", 2, "1 tsp garlic powder"],
    ["1¼ cups water (for rice)", 2, "2½ cups water (for rice)"],
    ["1 cup rice (dry)", 2, "2 cups rice (dry)"],
    ["1 can beans, drained", 3, "3 cans beans, drained"],
    ["6 cloves garlic, minced", 0.5, "3 cloves garlic, minced"],
    ["1 stick butter or margarine", 2, "2 sticks butter or margarine"],
    ["1½ large sweet onions, small diced", 2, "3 large sweet onions, small diced"],
    ["1 packet boneless skinless chicken thighs (usually 4–5 thighs)", 2, "2 packets boneless skinless chicken thighs (usually 4–5 thighs)"],
    ["2–3 tbsp olive oil", 2, "4–6 tbsp olive oil"],
    ["1/2 cup milk", 3, "1½ cups milk"],
    ["5 burger buns", 1.2, "6 burger buns"],
  ])("%s ×%s", (text, f, want) => {
    expect(scaleText(text, f)).toEqual({ text: want, scaled: true });
  });

  it("leaves lines without an amount as written, and says so", () => {
    expect(scaleText("Salt to taste", 2)).toEqual({ text: "Salt to taste", scaled: false });
    expect(scaleText("Pinch of salt", 2)).toEqual({ text: "Pinch of salt", scaled: false });
  });

  it("at 1× every legacy line is unchanged", () => {
    const seed = buildSeedFile(LEGACY);
    for (const r of seed.recipes) for (const g of r.groups) for (const i of g.ingredients) expect(scaleText(i.displayText, 1).text).toBe(i.displayText);
  });
});

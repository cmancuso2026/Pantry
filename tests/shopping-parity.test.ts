/**
 * Shopping-list parity (SPEC §5): the TypeScript port must produce exactly what the
 * legacy page's own buildList() produces — checked against committed fixtures and
 * against the legacy code evaluated live.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { legacyBuildList, legacyFormatters } from "../scripts/lib/legacy-extract";
import { buildSeedFile } from "../scripts/migrate-legacy";
import { buildList, fmtAmounts, fmtNum, fmtUnit, listText } from "../src/lib/shopping";
import { LEGACY, ROOT } from "./helpers";

const seed = buildSeedFile(LEGACY);
const fixtures = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/shopping-parity.json"), "utf8")) as Record<
  string,
  { selected: string[]; list: unknown }
>;
const port = (sel: string[], hh = seed.household.items) => buildList(sel, seed.recipes, seed.storeCategories, hh);

describe("shopping list parity with legacy buildList()", () => {
  it("{Burgers, Korean Beef, Pot Roast} matches the committed fixture (items, categories, amounts, from)", () => {
    const f = fixtures["burgers+korean-beef+pot-roast"]!;
    expect(f.selected).toEqual(["burgers", "korean-beef", "pot-roast"]);
    expect(port(f.selected)).toEqual(f.list);
  });

  for (const [name, f] of Object.entries(fixtures)) {
    it(`fixture "${name}" matches`, () => {
      expect(port(f.selected)).toEqual(f.list);
    });
  }

  it("matches the live legacy code for every single recipe", () => {
    for (const r of seed.recipes) {
      expect(port([r.id])).toEqual(legacyBuildList(LEGACY, [r.id]));
    }
  });

  it("matches the live legacy code with custom household items", () => {
    const hh = [
      { name: "Diapers", group: "Baby" as const },
      { name: "Dog food", group: "Pet" as const },
      { name: "Toilet paper", group: "Paper Goods" as const },
      { name: "Sponges", group: "Cleaning" as const },
      { name: "Batteries", group: "Other" as const },
    ];
    const sel = ["household", "gumbo", "marry-me"];
    expect(port(sel, hh)).toEqual(legacyBuildList(LEGACY, sel, hh));
  });

  it("listText formats like the legacy Copy/Slack text and skips crossed-off items", () => {
    const sel = ["burgers"];
    const cats = port(sel);
    const text = listText(false, cats, sel, seed.recipes, ["meat|Ground beef (80/20)"]);
    expect(text.startsWith("Shopping list: Homemade Beef Burgers\n")).toBe(true);
    expect(text).not.toContain("Ground beef");
    expect(text).toContain("\nBREAD & BAKERY\n- Burger buns (5)\n");
    expect(listText(true, cats, sel, seed.recipes, [])).toContain("**Bread & Bakery**");
  });
});

describe("unit helpers match legacy fmtNum / fmtUnit / fmtAmounts", () => {
  const L = legacyFormatters(LEGACY);
  it("fmtNum", () => {
    for (let n = 0; n <= 12; n += 0.0625) expect(fmtNum(n)).toBe(L.fmtNum(n));
    for (const n of [0.333, 0.667, 1.2, 2.45, 7.9, 0.1]) expect(fmtNum(n)).toBe(L.fmtNum(n));
  });
  it("fmtUnit", () => {
    for (const u of ["", "lb", "tsp", "tbsp", "cup cooked", "leaf", "clove", "oz", "whole", "glass", "sprigs"]) {
      for (const n of [0.5, 1, 2]) expect(fmtUnit(u, n)).toBe(L.fmtUnit(u, n));
    }
  });
  it("fmtAmounts (volume merging and mixed units)", () => {
    const cases: Record<string, number>[] = [
      { tsp: 1 }, { tsp: 0.5 }, { tsp: 4 }, { tbsp: 1, tsp: 1 }, { tbsp: 8 }, { cup: 0.25 }, { cup: 1, tbsp: 2 },
      { tsp: 50 }, { cup: 3.1 }, { tbsp: 2.5 }, { "": 3 }, { lb: 2, "": 1 }, { cup: 1, clove: 2 }, { "cup cooked": 3 },
      { tsp: 23 }, { tsp: 24 }, { tsp: 30 }, { tbsp: 16, tsp: 1 },
    ];
    for (const c of cases) expect(fmtAmounts(c)).toBe(L.fmtAmounts(c));
  });
});

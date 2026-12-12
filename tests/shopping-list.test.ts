/** Phase 4 shopping list: list ops, servings scaling, added items, section guesses, and the shared list service. */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { applyOp, EMPTY_LIST, listExtras, type ListOp, type ListState } from "../src/lib/list";
import { createGroup, listGroups, updateGroup } from "../src/server/shop-groups";
import { ADDED_LABEL, buildList, guessSection, listText, servesNumber, servingsLabel, splitStaples } from "../src/lib/shopping";
import { buildSeedFile } from "../scripts/migrate-legacy";
import { seedDatabase } from "../prisma/seed";
import { changeList, getCatalog, getList } from "../src/server/shopping-list";
import { LEGACY, testDb, wipe } from "./helpers";

const seed = buildSeedFile(LEGACY);
const run = (...ops: ListOp[]): ListState => ops.reduce(applyOp, EMPTY_LIST);
const list = (sel: string[], opts = {}) => buildList(sel, seed.recipes, seed.storeCategories, [], opts);
const find = (cats: ReturnType<typeof list>, name: string) => cats.flatMap((c) => c.items).find((i) => i.name === name);

describe("list operations", () => {
  it("toggles recipes, keeps servings, and clears", () => {
    let s = run({ op: "toggleRecipe", id: "burgers" }, { op: "setFactor", id: "burgers", factor: 2 });
    expect(s.recipes).toEqual([{ id: "burgers", factor: 2 }]);
    s = applyOp(s, { op: "toggleRecipe", id: "burgers" });
    expect(s.recipes).toEqual([]);
    expect(applyOp(run({ op: "toggleRecipe", id: "x" }, { op: "toggleChecked", key: "a|b" }), { op: "clear" })).toEqual(EMPTY_LIST);
  });

  it("adds items once (case-insensitive), removes them, and un-crosses re-added items", () => {
    let s = run({ op: "addItems", items: [{ name: "Salt", section: "spices" }, { name: " salt ", section: "spices" }, { name: "Milk", section: "dairy" }] });
    expect(s.items).toEqual([{ name: "Salt", section: "spices" }, { name: "Milk", section: "dairy" }]);
    s = applyOp(s, { op: "toggleChecked", key: "dairy|Milk" });
    s = applyOp(s, { op: "addItems", items: [{ name: "milk", section: "dairy" }] });
    expect(s.checked).toEqual([]);
    s = applyOp(s, { op: "removeItems", names: ["SALT"] });
    expect(s.items.map((i) => i.name)).toEqual(["Milk"]);
    s = applyOp(s, { op: "setSection", name: "milk", section: "hh:Other" });
    expect(s.items).toEqual([{ name: "Milk", section: "hh:Other" }]);
  });

  it("marks a whole section on and off", () => {
    let s = run({ op: "setChecked", keys: ["a|1", "a|2"], on: true });
    expect(s.checked).toEqual(["a|1", "a|2"]);
    s = applyOp(s, { op: "setChecked", keys: ["a|1", "a|2"], on: false });
    expect(s.checked).toEqual([]);
  });
});

describe("shopping groups", () => {
  const seasonings = { id: "g1", name: "Seasonings", items: [{ name: "Kosher salt", section: "spices" }, { name: "Smoked paprika", section: "spices" }] };

  it("are picked like recipes, cleared with the list, and their items are labelled with the group", () => {
    let s = run({ op: "toggleGroup", id: "g1" });
    expect(s.groups).toEqual(["g1"]);
    const { extras, keepFrom } = listExtras(s, [seasonings, { id: "g2", name: "Other", items: [{ name: "Foil", section: "hh:Other" }] }], ADDED_LABEL);
    expect(extras).toEqual(seasonings.items.map((i) => ({ ...i, from: "Seasonings" })));
    const cats = list(["burgers"], { extras });
    expect(find(cats, "Kosher salt")!.from).toEqual(["Homemade Beef Burgers", "Seasonings"]);
    expect(find(cats, "Smoked paprika")!.from).toEqual(["Seasonings"]);
    // Picked on purpose, so not hidden as a pantry staple.
    const { hidden } = splitStaples(cats, s.staples, keepFrom);
    expect(hidden.map((i) => i.name)).not.toContain("Kosher salt");
    expect(hidden.map((i) => i.name)).toContain("Black pepper");
    s = applyOp(s, { op: "clear" });
    expect(s.groups).toEqual([]);
  });
});

describe("pantry staples", () => {
  it("starts with salt, pepper and oils, and keeps the settings when the list is cleared", () => {
    let s = run({ op: "setStaple", name: "Ketchup", on: true }, { op: "setStaple", name: "black pepper", on: false }, { op: "showStaples", on: true });
    expect(s.staples).toContain("ketchup");
    expect(s.staples).toContain("kosher salt");
    expect(s.staples).not.toContain("black pepper");
    s = applyOp(applyOp(s, { op: "toggleRecipe", id: "burgers" }), { op: "clear" });
    expect(s.recipes).toEqual([]);
    expect(s.staples).toContain("ketchup");
    expect(s.showStaples).toBe(true);
  });

  it("leaves staples off the list and drops sections that only held staples", () => {
    const all = list(["burgers"]);
    const { cats, hidden } = splitStaples(all, run().staples);
    expect(hidden.map((i) => i.name).sort()).toEqual(["Black pepper", "Garlic powder", "Kosher salt", "Onion powder"]);
    expect(cats.some((c) => c.k === "spices")).toBe(false);
    expect(cats.flatMap((c) => c.items).length + hidden.length).toBe(all.flatMap((c) => c.items).length);
  });
});

describe("servings scaling", () => {
  it("1× is exactly the legacy list (no options = same as factor 1)", () => {
    const sel = ["burgers", "korean-beef", "pot-roast"];
    expect(list(sel, { factors: { burgers: 1, "korean-beef": 1, "pot-roast": 1 } })).toEqual(list(sel));
  });

  it("multiplies measured amounts and leaves unmeasured lines alone", () => {
    const r = seed.recipes.find((x) => x.id === "burgers")!;
    const lines = r.groups.flatMap((g) => g.ingredients.flatMap((i) => i.shopping));
    const measured = lines.find((l) => l.qty !== null && !l.unit)!;
    const base = find(list(["burgers"]), measured.item)!;
    const doubled = find(list(["burgers"], { factors: { burgers: 2 } }), measured.item)!;
    expect(base.amount).toBe(String(measured.qty));
    expect(doubled.amount).toBe(String(measured.qty! * 2));
    const loose = lines.find((l) => l.qty === null);
    if (loose) expect(find(list(["burgers"], { factors: { burgers: 2 } }), loose.item)!.amount).toBe(find(list(["burgers"]), loose.item)!.amount);
  });

  it("scales only the recipe it belongs to when recipes share an item", () => {
    const a = find(list(["korean-beef", "pot-roast"], { factors: { "korean-beef": 2 } }), "Garlic")!;
    expect(a.amount).not.toBe(find(list(["korean-beef", "pot-roast"]), "Garlic")!.amount);
    expect(a.from).toEqual(["Korean Beef Bowl", "Classic Red Wine Pot Roast"]);
  });

  it("servings labels: a count (or range) when stated, a multiplier otherwise", () => {
    expect(servesNumber("4")).toBe(4);
    expect(servesNumber("3–4")).toBeNull();
    expect(servesNumber(null)).toBeNull();
    expect(servingsLabel("4", 1.5)).toBe("serves 6");
    expect(servingsLabel("3–4", 2)).toBe("serves 6–8");
    expect(servingsLabel(null, 0.5)).toBe("½×");
  });
});

describe("added items", () => {
  it("are listed in their section with no amount, marked as added", () => {
    const cats = list([], { extras: [{ name: "Chicken bouillon", section: "broth" }, { name: "Trash bags", section: "hh:Cleaning" }] });
    expect(cats.map((c) => c.k)).toEqual(["broth", "hh:Cleaning"]);
    expect(find(cats, "Chicken bouillon")).toMatchObject({ amount: "", from: [ADDED_LABEL], key: "broth|Chicken bouillon" });
  });

  it("join a recipe line with the same name, keeping the recipe amount plus 'more'", () => {
    const base = find(list(["korean-beef"]), "Garlic")!;
    const merged = find(list(["korean-beef"], { extras: [{ name: "garlic", section: "produce" }] }), "Garlic")!;
    expect(merged.amount).toBe(base.amount + " + more");
    expect(merged.from).toEqual(["Korean Beef Bowl", ADDED_LABEL]);
    expect(merged.key).toBe(base.key);
  });

  it("an unknown section falls back to Other", () => {
    expect(list([], { extras: [{ name: "Thing", section: "nope" }] })[0]!.k).toBe("hh:Other");
  });

  it("copy text names scaled recipes and counts added items", () => {
    const cats = list(["burgers"], { factors: { burgers: 2 }, extras: [{ name: "Milk", section: "dairy" }] });
    const t = listText(false, cats, ["burgers"], seed.recipes, [], { factors: { burgers: 2 }, addedCount: 1 });
    expect(t.split("\n")[0]).toMatch(/^Shopping list: Homemade Beef Burgers \((serves \d+|2×)\), 1 added item$/);
    expect(t).toContain("- Milk\n");
  });
});

describe("section guesses", () => {
  it("prefers the catalog, then recipes, then household rules, then Other", () => {
    expect(guessSection("Salt", [{ key: "salt", section: "baking" }], seed.recipes)).toBe("baking");
    expect(guessSection("garlic", [], seed.recipes)).toBe("produce");
    expect(guessSection("Paper towels", [], seed.recipes)).toBe("hh:Paper Goods");
    expect(guessSection("Batteries", [], seed.recipes)).toBe("hh:Other");
  });
});

describe("shared list service", () => {
  const db = testDb();
  beforeEach(async () => {
    await wipe(db);
    await seedDatabase(testDb(), { log: false });
  });
  afterAll(() => db.$disconnect());

  it("saves shopping groups and drops repeated items", async () => {
    const g = await createGroup(db, " Seasonings ");
    await updateGroup(db, g.id, { items: [{ name: "Salt", section: "spices" }, { name: "salt", section: "spices" }, { name: "Paprika", section: "spices" }] });
    expect(await listGroups(db)).toEqual([{ id: g.id, name: "Seasonings", items: [{ name: "Salt", section: "spices" }, { name: "Paprika", section: "spices" }] }]);
    await changeList(db, [{ op: "toggleGroup", id: g.id }]);
    expect((await getList(db)).groups).toEqual([g.id]);
  });

  it("starts empty with the legacy household items as quick-add items", async () => {
    expect(await getList(db)).toEqual(EMPTY_LIST);
    expect((await getCatalog(db)).map((c) => [c.name, c.section])).toEqual([
      ["Toilet paper", "hh:Paper Goods"],
      ["Paper towels", "hh:Paper Goods"],
    ]);
  });

  it("saves changes, remembers new items, and keeps the catalog's own section", async () => {
    await changeList(db, [{ op: "toggleRecipe", id: "burgers" }, { op: "addItems", items: [{ name: "Chicken bouillon", section: "broth" }, { name: "toilet paper", section: "hh:Other" }] }]);
    const s = await getList(db);
    expect(s.recipes).toEqual([{ id: "burgers", factor: 1 }]);
    expect(s.items.map((i) => i.name)).toEqual(["Chicken bouillon", "toilet paper"]);
    const cat = await getCatalog(db);
    expect(cat.map((c) => c.name)).toEqual(["Toilet paper", "Paper towels", "Chicken bouillon"]);
    expect(cat.find((c) => c.key === "toilet paper")!.section).toBe("hh:Paper Goods");
    await changeList(db, [{ op: "setSection", name: "Chicken bouillon", section: "sauces" }]);
    expect((await getCatalog(db)).find((c) => c.key === "chicken bouillon")!.section).toBe("sauces");
  });

  it("concurrent changes don't lose each other", async () => {
    await Promise.all(["Eggs", "Milk", "Rice", "Beans", "Bread"].map((name) => changeList(db, [{ op: "addItems", items: [{ name, section: "hh:Other" }] }])));
    expect((await getList(db)).items.map((i) => i.name).sort()).toEqual(["Beans", "Bread", "Eggs", "Milk", "Rice"]);
  });

  it("rejects a change that would make the list invalid, leaving it as it was", async () => {
    await expect(changeList(db, [{ op: "setFactor", id: "burgers", factor: 999 } as ListOp])).rejects.toThrow();
    expect(await getList(db)).toEqual(EMPTY_LIST);
  });
});

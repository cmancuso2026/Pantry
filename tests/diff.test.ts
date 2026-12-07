import { describe, expect, it } from "vitest";
import { buildSeedFile } from "../scripts/migrate-legacy";
import { snapshotToDraft } from "../src/lib/recipe/draft";
import { diffLines, diffRecipes } from "../src/lib/recipe/diff";
import { LEGACY } from "./helpers";

const seed = buildSeedFile(LEGACY);
const burgers = snapshotToDraft(seed.recipes.find((r) => r.id === "burgers")!);

describe("diffLines", () => {
  it("aligns lines and pairs replacements as changed", () => {
    expect(diffLines(["a", "b", "c"], ["a", "x", "c", "d"])).toEqual([
      { status: "same", before: "a", after: "a" },
      { status: "changed", before: "b", after: "x" },
      { status: "same", before: "c", after: "c" },
      { status: "added", after: "d" },
    ]);
    expect(diffLines(["a", "b"], ["b"])).toEqual([
      { status: "removed", before: "a" },
      { status: "same", before: "b", after: "b" },
    ]);
  });
});

describe("diffRecipes", () => {
  it("reports no changes for an identical copy", () => {
    expect(diffRecipes(burgers, structuredClone(burgers)).changed).toBe(false);
  });
  it("highlights changed fields, ingredients, steps and notes", () => {
    const p = structuredClone(burgers);
    p.serves = "6";
    p.groups[0]!.ingredients[0]!.displayText = "TEST changed line";
    p.groups[0]!.ingredients.push({ displayText: "TEST added line", shopping: [] });
    p.steps.splice(0, 1);
    p.notes.push("TEST note");
    const d = diffRecipes(burgers, p);
    expect(d.fields).toEqual([{ key: "serves", label: "Serves", before: burgers.serves, after: "6" }]);
    const g = d.groups[0]!;
    expect(g.status).toBe("changed");
    expect(g.lines[0]).toEqual({ status: "changed", before: burgers.groups[0]!.ingredients[0]!.displayText, after: "TEST changed line" });
    expect(g.lines.at(-1)).toEqual({ status: "added", after: "TEST added line" });
    expect(d.steps[0]!.status).toBe("removed");
    expect(d.notes.at(-1)).toEqual({ status: "added", after: "TEST note" });
    expect(d.changed).toBe(true);
  });
  it("detects renamed, added and removed groups", () => {
    const p = structuredClone(burgers);
    p.groups[0]!.name = "TEST renamed";
    const removed = p.groups.splice(1, 1)[0]!;
    p.groups.push({ name: "TEST group", ingredients: [{ displayText: "x", shopping: [] }] });
    const d = diffRecipes(burgers, p);
    expect(d.groups.find((x) => x.nameBefore === removed.name)?.status).toBe("removed");
    expect(d.groups.find((x) => x.nameAfter === "TEST group")?.status).toBe("added");
    expect(d.groups[0]).toMatchObject({ status: "changed", nameBefore: burgers.groups[0]!.name, nameAfter: "TEST renamed" });
  });
});

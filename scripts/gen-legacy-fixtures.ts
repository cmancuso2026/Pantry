/**
 * Generates tests/fixtures/shopping-parity.json by running the legacy page's own
 * buildList() in a vm sandbox. Re-run only if the legacy file changes.
 */
import fs from "node:fs";
import path from "node:path";
import { legacyBuildList, loadLegacy } from "./lib/legacy-extract";

const ROOT = path.resolve(import.meta.dirname, "..");
const LEGACY = path.join(ROOT, "legacy/recipe-flipbook.html");
export const PARITY_SELECTIONS: Record<string, string[]> = {
  "burgers+korean-beef+pot-roast": ["burgers", "korean-beef", "pot-roast"],
  "household+burgers": ["household", "burgers"],
  all: ["household", ...loadLegacy(LEGACY).RECIPES.map((r) => r.id)],
};

const out = Object.fromEntries(Object.entries(PARITY_SELECTIONS).map(([k, sel]) => [k, { selected: sel, list: legacyBuildList(LEGACY, sel) }]));
const file = path.join(ROOT, "tests/fixtures/shopping-parity.json");
fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
console.log(`Wrote ${Object.keys(out).length} fixtures to ${path.relative(ROOT, file)}`);

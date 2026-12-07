/**
 * Reads the legacy Recipe Flipbook page and evaluates selected top-level
 * declarations from its <script> in a Node `vm` sandbox (no DOM, no network).
 *
 * Recipe content is never regex-parsed or retyped: the declarations are located
 * with a real JS parser (acorn) and executed as written.
 */
import fs from "node:fs";
import vm from "node:vm";
import * as acorn from "acorn";

export type LegacyAmount = string;
export type LegacyShopTriple = [string, string, LegacyAmount];
export type LegacyIngredient =
  | string
  | [string, "skip"]
  | [string, string, string, LegacyAmount]
  | [string, LegacyShopTriple[]];
export type LegacyStepBody = string | { sub: string; text: string };
export type LegacyStep = LegacyStepBody | [LegacyStepBody, string];
export interface LegacyRecipe {
  id: string;
  icon: string;
  title: string;
  desc: string;
  serves: number | string | null;
  time: string | null;
  extra?: string;
  groups: [string, LegacyIngredient[]][];
  steps: LegacyStep[];
  notes: string[];
  source: string;
}
export interface LegacyHouseholdItem {
  name: string;
  group: string;
}
export interface LegacyData {
  ICONS: Record<string, string>;
  CATS: [string, string][];
  RECIPES: LegacyRecipe[];
  RCATS: [string, string, string][];
  CAT_OF: Record<string, string>;
  HH_GROUPS: string[];
  REM_DEFAULT: {
    items: LegacyHouseholdItem[];
    repeat: "weekly" | "monthly";
    day: number;
    time: string;
    enabled: boolean;
  };
}

interface TopLevel {
  names: string[];
  source: string;
}

export function readLegacyScript(htmlPath: string): string {
  const html = fs.readFileSync(htmlPath, "utf8");
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? "");
  const main = scripts.find((s) => s.includes("const RECIPES"));
  if (!main) throw new Error(`No <script> defining RECIPES found in ${htmlPath}`);
  return main;
}

function topLevelDeclarations(script: string): TopLevel[] {
  const ast = acorn.parse(script, { ecmaVersion: "latest", sourceType: "script" }) as unknown as {
    body: Array<{
      type: string;
      start: number;
      end: number;
      id?: { name: string };
      declarations?: Array<{ id: { type: string; name?: string } }>;
    }>;
  };
  return ast.body.map((node) => {
    const names: string[] = [];
    if (node.type === "VariableDeclaration") {
      for (const d of node.declarations ?? []) if (d.id.type === "Identifier" && d.id.name) names.push(d.id.name);
    } else if (node.type === "FunctionDeclaration" && node.id) {
      names.push(node.id.name);
    }
    return { names, source: script.slice(node.start, node.end) };
  });
}

/** Builds source for the requested declarations, in their original order. */
function pick(script: string, wanted: string[]): string {
  const decls = topLevelDeclarations(script);
  const found = new Set<string>();
  const parts: string[] = [];
  for (const d of decls) {
    if (d.names.some((n) => wanted.includes(n))) {
      d.names.forEach((n) => found.add(n));
      parts.push(d.source);
    }
  }
  const missing = wanted.filter((w) => !found.has(w));
  if (missing.length) throw new Error(`Legacy script is missing declarations: ${missing.join(", ")}`);
  return parts.join("\n");
}

/** Run code in an empty sandbox and return plain (JSON-cloned) values. */
function runSandbox<T>(code: string, exportExpr: string): T {
  const ctx = vm.createContext(Object.create(null));
  const out = vm.runInContext(`${code}\n;JSON.stringify(${exportExpr});`, ctx, { timeout: 2000 });
  return JSON.parse(out as string) as T;
}

const DATA_DECLS = [
  "ICONS",
  "CATS",
  "RECIPES",
  "RCATS",
  "CAT_OF",
  "HH_GROUPS",
  "guessGroup",
  "normItems",
  "SELF_DM",
  "TRIGGER_FALLBACK",
  "REM_DEFAULT",
];

export function loadLegacy(htmlPath: string): LegacyData {
  const script = readLegacyScript(htmlPath);
  const code = pick(script, DATA_DECLS);
  return runSandbox<LegacyData>(
    code,
    "{ ICONS, CATS, RECIPES, RCATS, CAT_OF, HH_GROUPS, REM_DEFAULT: { items: REM_DEFAULT.items, repeat: REM_DEFAULT.repeat, day: REM_DEFAULT.day, time: REM_DEFAULT.time, enabled: REM_DEFAULT.enabled } }",
  );
}

export interface LegacyListCategory {
  k: string;
  label: string;
  items: { cat: string; name: string; amount: string; from: string[]; key: string }[];
}

/**
 * Evaluates the legacy page's own buildList() (and the helpers it depends on)
 * for a given selection, so tests can compare the port against the original.
 */
export function legacyBuildList(
  htmlPath: string,
  shopRecipes: string[],
  householdItems?: LegacyHouseholdItem[],
): LegacyListCategory[] {
  const script = readLegacyScript(htmlPath);
  const decls = topLevelDeclarations(script);
  // The legacy file assigns each recipe's category with this top-level statement.
  const catAssign = decls.find((d) => d.names.length === 0 && d.source.startsWith("RECIPES.forEach"));
  if (!catAssign) throw new Error("Legacy category assignment statement not found");
  const code = [
    pick(script, [
      ...DATA_DECLS,
      "ingShop",
      "shortTitle",
      "FRACS",
      "fmtNum",
      "NO_PLURAL",
      "fmtUnit",
      "TSP",
      "fmtAmounts",
      "buildList",
    ]),
    catAssign.source,
    `var shopRecipes = ${JSON.stringify(shopRecipes)};`,
    `var remState = { ...REM_DEFAULT${householdItems ? `, items: ${JSON.stringify(householdItems)}` : ""} };`,
  ].join("\n");
  return runSandbox<LegacyListCategory[]>(
    code,
    "buildList().map((c) => ({ k: c.k, label: c.label, items: c.items.map((i) => ({ cat: i.cat, name: i.name, amount: i.amount, from: [...i.from], key: i.key })) }))",
  );
}

/** Evaluates the legacy fmtNum/fmtUnit/fmtAmounts on given inputs. */
export function legacyFormatters(htmlPath: string): {
  fmtNum: (n: number) => string;
  fmtUnit: (u: string, n: number) => string;
  fmtAmounts: (units: Record<string, number>) => string;
} {
  const script = readLegacyScript(htmlPath);
  const ctx = vm.createContext(Object.create(null));
  vm.runInContext(
    pick(script, ["FRACS", "fmtNum", "NO_PLURAL", "fmtUnit", "TSP", "fmtAmounts"]) +
      "\n;this.__f = { fmtNum, fmtUnit, fmtAmounts };",
    ctx,
  );
  const f = (ctx as unknown as { __f: Record<string, (...a: unknown[]) => string> }).__f;
  return {
    fmtNum: (n) => f.fmtNum!(n),
    fmtUnit: (u, n) => f.fmtUnit!(u, n),
    fmtAmounts: (units) => f.fmtAmounts!(JSON.parse(JSON.stringify(units))),
  };
}

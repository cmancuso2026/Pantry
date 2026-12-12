/**
 * The simple recipe editor edits ingredients, steps and notes as plain text.
 * These functions turn the stored lists into text and back. Nothing is reworded:
 * a line or block that matches one already in the recipe gets that exact entry
 * back (shopping lines, subtitle and timer included), so saving an untouched
 * recipe changes nothing. Only new or edited ingredient lines get a shopping line
 * guessed from their own words (guessShoppingLine), and those are marked to check.
 */
import type { DraftRecipe } from "./draft";
import { leadingAmount } from "../scale";

type Group = DraftRecipe["groups"][number];
type Ingredient = Group["ingredients"][number];
type Step = DraftRecipe["steps"][number];
export type ShoppingLine = Ingredient["shopping"][number];

// ---------- ingredients ----------

/** "Sauce:" then one ingredient per line; a blank line between groups. */
export function groupsToText(groups: Group[]): string {
  return groups.map((g) => [`${g.name}:`, ...g.ingredients.map((i) => i.displayText)].join("\n")).join("\n\n");
}

export interface ParsedIngredients {
  groups: Group[];
  /** displayText of lines that aren't in `known` (new or edited): their shopping line was guessed. */
  fresh: string[];
}

/**
 * Text → groups. A line ending in ":" starts a group (unless it is exactly an
 * existing ingredient). Lines before the first header go in a group named like the
 * recipe's first group (or "Ingredients"). Each line reuses the shopping lines of a
 * known ingredient with the same text; otherwise `guess` is asked.
 */
export function textToGroups(text: string, known: Group[], guess: (displayText: string) => ShoppingLine | null, firstName = known[0]?.name || "Ingredients"): ParsedIngredients {
  const pool = new Map<string, Ingredient["shopping"][]>();
  for (const g of known) for (const i of g.ingredients) pool.set(i.displayText, [...(pool.get(i.displayText) ?? []), i.shopping]);
  const groups: Group[] = [];
  const fresh: string[] = [];
  let cur: Group | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.endsWith(":") && line.length > 1 && !pool.has(line)) {
      cur = { name: line.slice(0, -1).trim(), ingredients: [] };
      groups.push(cur);
      continue;
    }
    if (!cur) {
      cur = { name: firstName, ingredients: [] };
      groups.push(cur);
    }
    const reuse = pool.get(line)?.shift();
    if (reuse) cur.ingredients.push({ displayText: line, shopping: reuse.map((l) => ({ ...l })) });
    else {
      const l = guess(line);
      cur.ingredients.push({ displayText: line, shopping: l ? [l] : [] });
      fresh.push(line);
    }
  }
  return { groups: groups.filter((g) => g.ingredients.length || g.name), fresh };
}

// ---------- steps ----------

const stepBlock = (s: Step) => [s.subtitle ? `${s.subtitle}:` : null, s.text, s.timer ? `Timer: ${s.timer}` : null].filter((x): x is string => !!x).join("\n");

/** One block per step, a blank line between: optional "Heading:" line, the text, optional "Timer: 20 min" line. */
export function stepsToText(steps: Step[]): string {
  return steps.map(stepBlock).join("\n\n");
}

const blocks = (text: string) =>
  text
    .split(/\r?\n\s*\r?\n/)
    .map((b) => b.trim())
    .filter(Boolean);

export function textToSteps(text: string, known: Step[]): Step[] {
  const pool = new Map<string, Step[]>();
  for (const s of known) pool.set(stepBlock(s), [...(pool.get(stepBlock(s)) ?? []), s]);
  return blocks(text).map((b) => {
    const same = pool.get(b)?.shift();
    if (same) return { ...same };
    const lines = b.split(/\r?\n/).map((l) => l.trim());
    let subtitle: string | null = null;
    let timer: string | null = null;
    if (lines.length > 1 && lines[0]!.endsWith(":") && lines[0]!.length <= 60) subtitle = lines.shift()!.slice(0, -1).trim();
    const last = lines[lines.length - 1];
    if (lines.length > 1 && last && /^timer\s*:/i.test(last)) timer = lines.pop()!.replace(/^timer\s*:\s*/i, "").trim() || null;
    return { subtitle, text: lines.join(" ").trim(), timer };
  });
}

// ---------- notes ----------

export const notesToText = (notes: string[]) => notes.join("\n\n");
export const textToNotes = (text: string) => blocks(text).map((b) => b.replace(/\s*\r?\n\s*/g, " "));

// ---------- shopping line guess for a new or edited ingredient line ----------

const UNIT_WORDS: Record<string, string> = {
  cup: "cup", cups: "cup", c: "cup",
  tbsp: "tbsp", tbs: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp", t: "tbsp",
  tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp",
  lb: "lb", lbs: "lb", pound: "lb", pounds: "lb",
  oz: "oz", ounce: "oz", ounces: "oz",
  g: "g", gram: "g", grams: "g", kg: "kg", ml: "ml", l: "l", liter: "l", liters: "l",
  can: "can", cans: "can", clove: "clove", cloves: "clove", stick: "stick", sticks: "stick",
  pack: "pack", packs: "pack", package: "pack", packages: "pack", jar: "jar", jars: "jar",
  bunch: "bunch", bunches: "bunch", head: "head", heads: "head", stalk: "stalk", stalks: "stalk",
  slice: "slice", slices: "slice", sprig: "sprig", sprigs: "sprig", pinch: "pinch", dash: "dash",
  bag: "bag", bags: "bag", box: "box", boxes: "box", bottle: "bottle", bottles: "bottle", fillet: "fillet", fillets: "fillet",
};
const SIZE = /^(large|medium|small|extra[- ]large|big|whole|fresh)\s+/i;

const SECTION_WORDS: [RegExp, string][] = [
  [/\b(wine|beer|sake|bourbon|brandy|rum|vodka)\b/i, "alcohol"],
  [/\b(broth|stock|bouillon)\b/i, "broth"],
  [/\b(chicken|beef|pork|sausage|bacon|turkey|lamb|steak|ground|shrimp|salmon|trout|fish|crawfish|crab|ham|prosciutto|chorizo)\b/i, "meat"],
  [/\b(milk|cheese|butter|cream|egg|eggs|yogurt|parmesan|mozzarella|cheddar|ricotta|sour cream)\b/i, "dairy"],
  [/\b(oil|ghee|lard|shortening|cooking spray)\b/i, "oils"],
  [/\b(rice|pasta|spaghetti|penne|noodles?|orzo|quinoa|couscous|lasagna)\b/i, "grains"],
  [/\b(bread|buns?|tortillas?|rolls?|pita|baguette|breadcrumbs|panko)\b/i, "bakery"],
  [/\b(flour|sugar|baking|yeast|cornstarch|vanilla|cocoa|chocolate chips|honey)\b/i, "baking"],
  [/\b(sauce|ketchup|mustard|mayo|mayonnaise|vinegar|soy|worcestershire|sriracha|gochujang|salsa|dressing|paste)\b/i, "sauces"],
  [/\b(canned|beans|tomatoes, canned|diced tomatoes|crushed tomatoes|tomato sauce|coconut milk|chickpeas)\b/i, "canned"],
  [/\b(salt|pepper(corns)?|powder|paprika|cumin|oregano|thyme|basil, dried|seasoning|cinnamon|nutmeg|chili flakes|red pepper flakes|bay leaves?|spice)\b/i, "spices"],
];

/**
 * A first guess at the shopping line for an ingredient line, from its own words:
 * the leading amount, a unit word, and the rest as the item (sizes, notes in
 * parentheses and anything after a comma left out). The item and its store
 * section come from the same item in another recipe when there is one.
 * Always shown to Cole to check.
 */
export function guessShoppingLine(displayText: string, knownItems: { item: string; storeCategory: string }[], fallbackSection = "produce"): ShoppingLine | null {
  const { qty, rest } = leadingAmount(displayText.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " "));
  let words = rest;
  let unit: string | null = null;
  const u = /^([A-Za-z]+)\.?\s+/.exec(words);
  if (qty != null && u && UNIT_WORDS[u[1]!.toLowerCase()]) {
    unit = UNIT_WORDS[u[1]!.toLowerCase()]!;
    words = words.slice(u[0].length);
  }
  words = words.replace(/^of\s+/i, "").replace(SIZE, "").split(",")[0]!.replace(/\s+(to taste|for serving|for garnish|optional|divided)\b.*$/i, "").trim();
  if (!words) return null;
  const lower = words.toLowerCase();
  const sing = (s: string) => s.replace(/(es|s)$/i, "");
  // The same item in another recipe (longest name that appears in this line).
  const match = [...knownItems]
    .filter((k) => k.item.trim())
    .sort((a, b) => b.item.length - a.item.length)
    .find((k) => {
      const key = k.item.toLowerCase().replace(/\([^)]*\)/g, "").trim();
      return key && (lower === key || sing(lower) === sing(key) || lower.includes(key));
    });
  if (match) return { storeCategory: match.storeCategory, item: match.item, qty, unit };
  const section = SECTION_WORDS.find(([re]) => re.test(lower))?.[1] ?? fallbackSection;
  return { storeCategory: section, item: words.charAt(0).toUpperCase() + words.slice(1), qty, unit };
}

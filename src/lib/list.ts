/**
 * The shopping list as data, and every change to it as an operation. applyOp() is
 * pure and shared: the browser uses it for anonymous (local) lists and for instant
 * feedback, the server uses it for the shared household list and the Slack bot.
 */
import { z } from "zod";

export const MAX_FACTOR = 20;

/**
 * Pantry staples: things Cole likely has at home. They're left off the list unless
 * "Include pantry staples" is on. Stored as lowercase item names; Cole can mark or
 * unmark any item. This is only the starting set.
 */
export const DEFAULT_STAPLES = [
  "salt",
  "kosher salt",
  "black pepper",
  "garlic powder",
  "onion powder",
  "paprika",
  "olive oil",
  "vegetable oil",
  "cooking spray",
  "all-purpose flour",
  "butter",
  "sugar",
  "granulated sugar",
  "brown sugar",
];

export const ListStateSchema = z.object({
  recipes: z.array(z.object({ id: z.string().min(1).max(200), factor: z.number().positive().max(MAX_FACTOR) })).max(200),
  items: z.array(z.object({ name: z.string().trim().min(1).max(120), section: z.string().min(1).max(60) })).max(500),
  checked: z.array(z.string().max(300)).max(2000),
  /** Shopping groups (e.g. "Seasonings") picked like recipes; ids of ShopGroup rows. */
  groups: z.array(z.string().min(1).max(60)).max(100).default([]),
  staples: z.array(z.string().max(120)).max(500).default(DEFAULT_STAPLES),
  showStaples: z.boolean().default(false),
});
export type ListState = z.infer<typeof ListStateSchema>;
export type ListExtra = ListState["items"][number];

export const EMPTY_LIST: ListState = { recipes: [], items: [], checked: [], groups: [], staples: DEFAULT_STAPLES, showStaples: false };

const name = z.string().trim().min(1).max(120);
export const ListOpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("toggleRecipe"), id: z.string().min(1).max(200) }),
  z.object({ op: z.literal("setFactor"), id: z.string().min(1).max(200), factor: z.number().positive().max(MAX_FACTOR) }),
  z.object({ op: z.literal("addItems"), items: z.array(z.object({ name, section: z.string().min(1).max(60) })).min(1).max(50) }),
  z.object({ op: z.literal("removeItems"), names: z.array(name).min(1).max(50) }),
  z.object({ op: z.literal("setSection"), name, section: z.string().min(1).max(60) }),
  z.object({ op: z.literal("toggleChecked"), key: z.string().min(1).max(300) }),
  z.object({ op: z.literal("setChecked"), keys: z.array(z.string().min(1).max(300)).max(500), on: z.boolean() }),
  z.object({ op: z.literal("toggleGroup"), id: z.string().min(1).max(60) }),
  z.object({ op: z.literal("setStaple"), name, on: z.boolean() }),
  z.object({ op: z.literal("showStaples"), on: z.boolean() }),
  z.object({ op: z.literal("clear") }),
]);
export type ListOp = z.infer<typeof ListOpSchema>;

const lower = (s: string) => s.trim().toLowerCase();
/** Checked keys look like "<section>|<name>". */
const keyName = (k: string) => lower(k.slice(k.indexOf("|") + 1));

export function applyOp(s: ListState, op: ListOp): ListState {
  switch (op.op) {
    case "toggleRecipe":
      return s.recipes.some((r) => r.id === op.id)
        ? { ...s, recipes: s.recipes.filter((r) => r.id !== op.id) }
        : { ...s, recipes: [...s.recipes, { id: op.id, factor: 1 }] };
    case "setFactor":
      return {
        ...s,
        recipes: s.recipes.some((r) => r.id === op.id) ? s.recipes.map((r) => (r.id === op.id ? { ...r, factor: op.factor } : r)) : [...s.recipes, { id: op.id, factor: op.factor }],
      };
    case "addItems": {
      const have = new Set(s.items.map((i) => lower(i.name)));
      const add: ListExtra[] = [];
      for (const i of op.items) {
        const k = lower(i.name);
        if (have.has(k)) continue;
        have.add(k);
        add.push({ name: i.name.trim(), section: i.section });
      }
      // Re-adding something that was crossed off puts it back on the list.
      const readded = new Set(op.items.map((i) => lower(i.name)));
      return { ...s, items: [...s.items, ...add], checked: s.checked.filter((k) => !readded.has(keyName(k))) };
    }
    case "removeItems": {
      const gone = new Set(op.names.map(lower));
      return { ...s, items: s.items.filter((i) => !gone.has(lower(i.name))) };
    }
    case "setSection":
      return { ...s, items: s.items.map((i) => (lower(i.name) === lower(op.name) ? { ...i, section: op.section } : i)) };
    case "toggleChecked":
      return { ...s, checked: s.checked.includes(op.key) ? s.checked.filter((k) => k !== op.key) : [...s.checked, op.key] };
    case "setChecked":
      return { ...s, checked: op.on ? [...new Set([...s.checked, ...op.keys])] : s.checked.filter((k) => !op.keys.includes(k)) };
    case "toggleGroup":
      return { ...s, groups: s.groups.includes(op.id) ? s.groups.filter((g) => g !== op.id) : [...s.groups, op.id] };
    case "setStaple": {
      const k = lower(op.name);
      const rest = s.staples.filter((x) => x !== k);
      return { ...s, staples: op.on ? [...rest, k] : rest };
    }
    case "showStaples":
      return { ...s, showStaples: op.on };
    case "clear":
      // Clearing empties the list but keeps Cole's pantry staples settings.
      return { ...EMPTY_LIST, staples: s.staples, showStaples: s.showStaples };
  }
}

export const isStaple = (s: Pick<ListState, "staples">, itemName: string) => s.staples.includes(lower(itemName));

export const factorsOf = (s: ListState): Record<string, number> => Object.fromEntries(s.recipes.map((r) => [r.id, r.factor]));

export interface PickableGroup {
  id: string;
  name: string;
  items: { name: string; section: string }[];
}

/**
 * The list's own items plus the items of each picked shopping group (labelled with
 * the group's name), and the labels whose items are never hidden as staples.
 */
export function listExtras(s: ListState, groups: PickableGroup[], addedLabel: string) {
  const picked = groups.filter((g) => s.groups.includes(g.id));
  return {
    extras: [...s.items, ...picked.flatMap((g) => g.items.map((i) => ({ ...i, from: g.name })))],
    keepFrom: [addedLabel, ...picked.map((g) => g.name)],
  };
}

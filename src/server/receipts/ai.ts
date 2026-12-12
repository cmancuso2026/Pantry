/**
 * AI help for receipts, in two separate jobs:
 *  1. transcribe a receipt whose layout the rules don't know (Wild Fork, or a
 *     Publix email that didn't add up): copy every line as printed, nulls for
 *     anything not printed. Never improve.
 *  2. give printed item texts ("Quak Inst Grts Chse Lvr") a plain name and a
 *     category with a detail level. These are guesses, shown as such, and Cole's
 *     corrections always win.
 * Replies are plain JSON validated with Zod here.
 * (No "server-only" import so tests can drive it.)
 */
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { jsonFromReply } from "../extract/claude";
import { cents, type StoreId, type Transcript } from "./types";

export const CATEGORIES = [
  "Produce",
  "Meat",
  "Seafood",
  "Dairy & Eggs",
  "Deli",
  "Bakery",
  "Frozen",
  "Pantry",
  "Snacks & Sweets",
  "Beverages",
  "Alcohol",
  "Baby",
  "Household",
  "Personal Care",
  "Pet",
  "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Categories that are food (used for meal ideas). */
export const FOOD_CATEGORIES = new Set<string>(["Produce", "Meat", "Seafood", "Dairy & Eggs", "Deli", "Bakery", "Frozen", "Pantry"]);

// ---------- 1. transcription ----------

const Money = z
  .string()
  .nullable()
  .refine((s) => s == null || cents(s) != null, "must be a money amount like \"12.99\" or null");
const Dec = z
  .string()
  .nullable()
  .refine((s) => s == null || /^\d+(\.\d+)?$/.test(s), "must be a number like \"2\" or \"0.39\", or null");

export const TranscriptWire = z.object({
  isReceipt: z.boolean(),
  storeName: z.string().nullable(),
  location: z.string().nullable(),
  purchasedAtText: z.string().nullable(),
  purchasedAtLocal: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    .nullable(),
  subtotal: Money,
  tax: Money,
  total: Money,
  savings: Money,
  orderNumber: z.string().nullable(),
  lines: z.array(
    z.object({
      kind: z.enum(["item", "adjustment"]),
      text: z.string().min(1),
      printed: z.array(z.string()).min(1),
      qty: Dec,
      weight: Dec,
      unit: z.string().nullable(),
      unitPrice: Money,
      deal: z.string().nullable(),
      price: Money,
      savings: Money,
    }),
  ),
  missing: z.array(z.string()),
});
export type TranscriptWire = z.infer<typeof TranscriptWire>;

const TRANSCRIBE_SYSTEM = `You transcribe grocery receipt emails into JSON. Transcribe, never improve:
- Copy each purchased item's text exactly as printed (keep abbreviations, capitals, sizes). Never expand, correct or guess names.
- One entry per printed item line, in printed order, even when an item repeats. "printed" holds the receipt line(s) it came from, verbatim.
- price is the amount charged for that line as printed. Discounts printed on their own line for the whole order (coupons, perks, promo codes) are kind "adjustment" with a negative price. Delivery, shipping and service fees are kind "item" with their text as printed.
- qty, weight, unit, unitPrice, deal and savings only when printed for that line; otherwise null.
- Money as printed digits like "12.99" or "-3.00"; never compute a value that isn't printed.
- subtotal, tax, total and savings for the whole order as printed; null if not printed.
- purchasedAtText: the order/purchase date and time exactly as printed; purchasedAtLocal: the same as "YYYY-MM-DDTHH:mm" (use 12:00 when only a date is printed); null if no date is printed.
- orderNumber: the order number if printed, else null. Never copy card numbers, payment details, names or addresses of the customer.
- missing: list the field names that a receipt normally has but this one doesn't print (e.g. "tax", "purchasedAtText").
- isReceipt false (and empty lines) when the email is not a receipt or order confirmation for a purchase (newsletters, offers, shipping-only notices without prices).
Reply with only one JSON object with exactly these keys: isReceipt, storeName, location, purchasedAtText, purchasedAtLocal, subtotal, tax, total, savings, orderNumber, lines (each: kind, text, printed, qty, weight, unit, unitPrice, deal, price, savings), missing.`;

export type Transcriber = (body: string, store: StoreId) => Promise<{ transcript: Transcript | null; model: string }>;

export function fromWire(w: TranscriptWire, store: StoreId): Transcript | null {
  if (!w.isReceipt) return null;
  return {
    store,
    storeName: w.storeName?.trim() || (store === "publix" ? "Publix" : "Wild Fork"),
    location: w.location,
    purchasedAtText: w.purchasedAtText,
    purchasedAtLocal: w.purchasedAtLocal,
    subtotalCents: cents(w.subtotal),
    taxCents: cents(w.tax),
    totalCents: cents(w.total),
    savingsCents: cents(w.savings),
    lines: w.lines.map((l) => ({
      kind: l.kind,
      text: l.text,
      printed: l.printed,
      qty: l.qty,
      weight: l.weight,
      unit: l.unit,
      unitPriceCents: cents(l.unitPrice),
      deal: l.deal,
      priceCents: cents(l.price),
      savingsCents: cents(l.savings),
      taxFlag: null,
      flags: l.price == null ? ["Price not printed"] : [],
    })),
    flags: w.missing.map((m) => `Not printed: ${m}`),
    uniqueBits: w.orderNumber ? [`order ${w.orderNumber}`] : [],
    engine: "claude",
  };
}

async function askJson(client: Anthropic, model: string, system: string, user: string, effort: "low" | "medium") {
  const res = await client.beta.messages.create({
    model,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort },
    system,
    messages: [{ role: "user", content: user }],
  });
  if (res.stop_reason === "refusal") throw new Error("The AI declined to read this email");
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return { raw: jsonFromReply(text), model: res.model, usage: res.usage };
}

export function createClaudeTranscriber(client: Anthropic, model: string): Transcriber {
  return async (body, store) => {
    const user = `Receipt email from ${store === "publix" ? "Publix" : "Wild Fork"}:\n<email>\n${body.slice(0, 60_000)}\n</email>`;
    let last = "";
    for (let attempt = 1; attempt <= 2; attempt++) {
      const r = await askJson(client, model, TRANSCRIBE_SYSTEM, attempt === 1 ? user : `${user}\n\nYour previous reply failed validation: ${last}. Reply again with corrected JSON.`, "medium");
      const parsed = TranscriptWire.safeParse(r.raw);
      if (parsed.success) {
        console.log(JSON.stringify({ evt: "receipts.transcribed", store, model: r.model, inputTokens: r.usage.input_tokens, outputTokens: r.usage.output_tokens }));
        return { transcript: fromWire(parsed.data, store), model: r.model };
      }
      last = parsed.error.issues.slice(0, 8).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    }
    throw new Error(`The AI's transcription didn't validate: ${last}`);
  };
}

// ---------- 2. plain names and categories ----------

export const NamedItemWire = z.object({
  items: z.array(
    z.object({
      id: z.number().int(),
      name: z.string().trim().min(1).max(80),
      category: z.enum(CATEGORIES),
      detail: z.string().trim().min(1).max(40),
    }),
  ),
});

export interface ItemToName {
  key: string;
  store: StoreId | string;
  text: string;
}
export interface NamedItem {
  key: string;
  name: string;
  category: Category;
  detail: string;
}
export type ItemNamer = (items: ItemToName[], examples: { text: string; name: string; category: string; detail: string }[]) => Promise<{ items: NamedItem[]; model: string }>;

const NAME_SYSTEM = `You label grocery receipt item texts, which are abbreviated register text (e.g. "Quak Inst Grts Chse Lvr" is Quaker instant grits, cheese lover's).
For each item give:
- name: a short plain name a person would put on a shopping list, in sentence case (e.g. "Quaker instant grits, cheese", "Chicken broth", "Huggies diapers size 4"). Keep brand only when it matters to the buyer. Never invent sizes or flavors that aren't in the text.
- category: one of ${CATEGORIES.join(", ")}.
- detail: one or two words narrowing the category, e.g. Meat → Chicken, Beef, Pork, Ham; Produce → Fruit, Vegetables, Herbs; Dairy & Eggs → Milk, Cheese, Yogurt, Butter, Eggs; Pantry → Pasta, Broth, Grains; Baby → Diapers, Wipes, Feeding.
If you can't tell what an item is, give your best reading of the text as the name and category "Other", detail "Unknown".
Follow the buyer's own earlier corrections when given. Reply with only {"items":[{"id":<number>,"name":...,"category":...,"detail":...}]} with one entry per input id.`;

export function createClaudeNamer(client: Anthropic, model: string): ItemNamer {
  return async (items, examples) => {
    const user =
      (examples.length ? `The buyer's own corrections (follow this style):\n${examples.map((e) => `- "${e.text}" → ${e.name} | ${e.category} → ${e.detail}`).join("\n")}\n\n` : "") +
      `Items:\n${items.map((it, i) => `${i}. [${it.store}] ${it.text}`).join("\n")}`;
    const r = await askJson(client, model, NAME_SYSTEM, user, "low");
    const parsed = NamedItemWire.parse(r.raw);
    const out: NamedItem[] = [];
    for (const p of parsed.items) {
      const it = items[p.id];
      if (it) out.push({ key: it.key, name: p.name, category: p.category, detail: p.detail });
    }
    return { items: out, model: r.model };
  };
}

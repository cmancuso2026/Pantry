/**
 * Made-up receipts for the demo (SPEC §10: no real data, no Gmail). One Publix
 * receipt in the real email layout (prisma/seed/demo/publix-receipt.txt, every
 * item and store fictional) is read by the same rules parser on several dates,
 * plus two made-up Wild Fork orders. Item names are fixed here, not AI.
 */
import type { PrismaClient } from "@prisma/client";
import { saveTranscript } from "../receipts/import";
import { parsePublix } from "../receipts/publix";
import { itemKeyOf, type Transcript } from "../receipts/types";

const NAMES: Record<string, [string, string, string]> = {
  "Sample Paper Towel 6Rl": ["Paper towels", "Household", "Paper goods"],
  "Test Brand Chkn Brst Bnls": ["Chicken breast", "Meat", "Chicken"],
  "Demo Whole Milk Gal": ["Whole milk", "Dairy & Eggs", "Milk"],
  Bananas: ["Bananas", "Produce", "Fruit"],
  Limes: ["Limes", "Produce", "Fruit"],
  "Sample Pasta Penne": ["Penne pasta", "Pantry", "Pasta"],
  "Fake Yel Onions 3Lb": ["Yellow onions", "Produce", "Vegetables"],
  "Ex Shredded Mozz 8Oz": ["Shredded mozzarella", "Dairy & Eggs", "Cheese"],
  "Sample Lager 6Pk": ["Lager 6-pack", "Alcohol", "Beer"],
  "Demo Ground Beef 2 lb": ["Ground beef", "Meat", "Beef"],
  "Demo Salmon Fillets 4-Pack": ["Salmon fillets", "Seafood", "Fish"],
};

const pad = (n: number) => String(n).padStart(2, "0");

export async function seedDemoReceipts(db: PrismaClient, body: string, now = new Date(), tz = "America/New_York") {
  // About every two weeks, the latest about two weeks ago, so a few items show as likely due.
  const daysAgo = [125, 111, 97, 83, 69, 55, 41, 27, 13];
  for (const [i, ago] of daysAgo.entries()) {
    const d = new Date(now.getTime() - ago * 86_400_000);
    const printed = `${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/${d.getUTCFullYear()} 05:${pad(10 + i)}PM`;
    const { transcript } = parsePublix(body.replace("03/08/2026 06:05PM", printed));
    await saveTranscript(db, { ...transcript, engine: "demo" }, { messageId: null, via: "demo", rawText: body, emailDate: null }, tz);
  }
  for (const [n, ago] of [62, 20].entries()) {
    const d = new Date(now.getTime() - ago * 86_400_000);
    const local = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T12:00`;
    const line = (text: string, price: number) => ({ kind: "item" as const, text, printed: [`${text} $${(price / 100).toFixed(2)}`], qty: "1", weight: null, unit: null, unitPriceCents: null, deal: null, priceCents: price, savingsCents: null, taxFlag: null, flags: [] });
    const t: Transcript = {
      store: "wildfork",
      storeName: "Wild Fork",
      location: null,
      purchasedAtText: local.slice(0, 10),
      purchasedAtLocal: local,
      subtotalCents: 6898,
      taxCents: null,
      totalCents: 6898,
      savingsCents: null,
      lines: [line("Demo Ground Beef 2 lb", 2499), line("Demo Salmon Fillets 4-Pack", 4399)],
      flags: ["Not printed: tax"],
      uniqueBits: [`order DEMO-${n + 1}`],
      engine: "demo",
    };
    await saveTranscript(db, t, { messageId: null, via: "demo", rawText: "Made-up Wild Fork order for the demo.", emailDate: null }, tz);
  }
  for (const [text, [name, category, detail]] of Object.entries(NAMES)) {
    const store = text.startsWith("Demo Ground") || text.startsWith("Demo Salmon") ? "wildfork" : "publix";
    await db.itemInfo.updateMany({ where: { key: itemKeyOf(store, text) }, data: { name, category, detail, source: "ai", model: "demo" } });
  }
}

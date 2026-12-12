/**
 * Seeds the DEMO database's template schema (SPEC §10): the 16 seed recipes,
 * with three held back to arrive as submissions, plus demo submissions built
 * from the same recipes (src/server/demo/fixtures.ts), and made-up receipts
 * (src/server/demo/receipts.ts). Wipes the template
 * first, so it refuses to run unless DEMO_MODE=true and --yes-wipe-demo is given.
 *   DEMO_MODE=true npx tsx prisma/seed-demo.ts --yes-wipe-demo
 */
import fs from "node:fs";
import path from "node:path";
import { PrismaClient, type Prisma } from "@prisma/client";
import sharp from "sharp";
import { SeedFileSchema } from "../src/lib/recipe/schema";
import { buildDemoSubmissions, HELD_OUT } from "../src/server/demo/fixtures";
import { seedDemoReceipts } from "../src/server/demo/receipts";
import { getStorage, type Storage } from "../src/server/storage";
import { seedDatabase } from "./seed";

export const DEMO_OWNER = { id: "demo-owner", email: "demo@example.invalid", name: "Demo visitor", role: "Owner" as const };
const ROOT = path.resolve(import.meta.dirname, "..");

export async function seedDemoTemplate(db: PrismaClient, storage: Storage) {
  await db.$executeRawUnsafe(
    `TRUNCATE "RecipeRevision","ShoppingLine","Ingredient","IngredientGroup","Step","Recipe","Category","StoreCategory","Icon","ShopItem","ShopGroup","ShoppingList","CalorieEstimate","Setting","Media","Submission","LoginToken","Session","User","RecipeTag","Tag","DisplayView","ReceiptLine","Receipt","ReceiptEmail","ItemInfo","GmailConnection" CASCADE`,
  );
  await seedDatabase(db, { log: false });
  await db.user.create({ data: DEMO_OWNER });
  await db.recipe.deleteMany({ where: { id: { in: Object.values(HELD_OUT) } } });

  const file = SeedFileSchema.parse(JSON.parse(fs.readFileSync(path.join(ROOT, "prisma/seed/recipes.json"), "utf8")));
  const bySlug = new Map(file.recipes.map((r) => [r.id, r]));
  const revs = await db.recipeRevision.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, recipeId: true } });
  const revisionOf = (id: string) => revs.find((r) => r.recipeId === id)?.id ?? null;

  const now = Date.now();
  for (const s of buildDemoSubmissions(bySlug, revisionOf)) {
    const { minutesAgo, ...data } = s.data;
    const at = new Date(now - minutesAgo * 60_000);
    const sub = await db.submission.create({ data: { ...data, createdAt: at, sentAt: at } as Prisma.SubmissionUncheckedCreateInput });
    if (s.photo) {
      const buf = fs.readFileSync(path.join(ROOT, "prisma/seed/demo", s.photo));
      const meta = await sharp(buf).metadata();
      const key = `demo/${s.photo}`;
      await storage.put(key, buf, "image/jpeg");
      await db.media.create({ data: { submissionId: sub.id, kind: "source", storageKey: key, contentType: "image/jpeg", width: meta.width!, height: meta.height!, bytes: buf.length } });
    }
  }
  // Phase 5: made-up receipts so Spending has something to show (the demo never reads email).
  await seedDemoReceipts(db, fs.readFileSync(path.join(ROOT, "prisma/seed/demo/publix-receipt.txt"), "utf8"));
  await db.$disconnect();
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  if (process.env.DEMO_MODE !== "true" || !process.argv.includes("--yes-wipe-demo")) {
    console.error("Refusing: this wipes the database. Run only against the demo database with DEMO_MODE=true and --yes-wipe-demo.");
    process.exit(1);
  }
  seedDemoTemplate(new PrismaClient(), getStorage())
    .then(() => console.log("Demo template seeded."))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}

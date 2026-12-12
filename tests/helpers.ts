import path from "node:path";
import { PrismaClient } from "@prisma/client";

export const ROOT = path.resolve(import.meta.dirname, "..");
export const LEGACY = path.join(ROOT, "legacy/recipe-flipbook.html");
export const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? "postgresql://postgres@localhost:5432/pantry_test";

export function testDb() {
  return new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });
}

/** Deletes all rows (keeps schema). */
export async function wipe(db: PrismaClient) {
  await db.$executeRawUnsafe(
    `TRUNCATE "RecipeRevision","ShoppingLine","Ingredient","IngredientGroup","Step","Recipe","Category","StoreCategory","Icon","ShopItem","ShopGroup","ShoppingList","CalorieEstimate","Setting","Media","Submission","LoginToken","Session","User","RecipeTag","Tag","DisplayView","ReceiptLine","Receipt","ReceiptEmail","ItemInfo","GmailConnection" CASCADE`,
  );
}

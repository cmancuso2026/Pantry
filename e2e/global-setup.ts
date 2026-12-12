import { execSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { seedDatabase } from "../prisma/seed";

export default async function setup() {
  const url = process.env.E2E_DATABASE_URL ?? "postgresql://postgres@localhost:5432/pantry_e2e";
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: url } });
  const db = new PrismaClient({ datasources: { db: { url } } });
  await db.$executeRawUnsafe(
    `TRUNCATE "RecipeRevision","ShoppingLine","Ingredient","IngredientGroup","Step","Recipe","Category","StoreCategory","Icon","ShopItem","ShopGroup","ShoppingList","CalorieEstimate","Setting","Media","Submission","LoginToken","Session","User","RecipeTag","Tag","DisplayView","ReceiptLine","Receipt","ReceiptEmail","ItemInfo","GmailConnection" CASCADE`,
  );
  await seedDatabase(db, { log: false });
}

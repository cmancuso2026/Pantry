import { execSync } from "node:child_process";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { seedDemoTemplate } from "../prisma/seed-demo";
import { localStorage } from "../src/server/storage";

export const DEMO_DB = process.env.DEMO_E2E_DATABASE_URL ?? "postgresql://postgres@localhost:5432/pantry_demo_e2e";

export default async function setup() {
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, DATABASE_URL: DEMO_DB } });
  const db = new PrismaClient({ datasources: { db: { url: DEMO_DB } } });
  // Fresh start: drop every visitor sandbox, then reseed the template.
  const schemas = await db.$queryRawUnsafe<{ nspname: string }[]>(`SELECT nspname FROM pg_namespace WHERE nspname LIKE 'demo\\_%'`);
  for (const s of schemas) await db.$executeRawUnsafe(`DROP SCHEMA "${s.nspname}" CASCADE`);
  await db.$executeRawUnsafe(`DROP TABLE IF EXISTS demo_sandbox, demo_ai_day`);
  await seedDemoTemplate(db, localStorage(path.resolve("test-results/demo-media")));
}

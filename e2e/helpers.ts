import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import type { Page } from "@playwright/test";

export const E2E_DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres@localhost:5432/pantry_e2e";
export const db = new PrismaClient({ datasources: { db: { url: E2E_DB } } });
export const OWNER_EMAIL = "owner-e2e@example.invalid";

/**
 * Signs in through the real confirm page. Instead of reading an email, the test
 * stores a sign-in token (hashed, as the app does) and opens the emailed link.
 */
export async function signIn(page: Page, email: string, role: "Owner" | "Editor", name?: string) {
  await db.user.upsert({ where: { email }, create: { email, role, name: name ?? null }, update: { disabled: false } });
  const token = crypto.randomBytes(24).toString("base64url");
  await db.loginToken.create({ data: { id: crypto.createHash("sha256").update(token).digest("hex"), email, expiresAt: new Date(Date.now() + 10 * 60_000) } });
  // Each test sign-in looks like its own client, so the whole suite stays under the
  // app's per-IP sign-in limit (20 per 15 minutes).
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": `10.0.${crypto.randomInt(256)}.${crypto.randomInt(256)}` });
  await page.goto(`/signin/confirm?token=${token}`);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin\/recipes$/);
}

export async function signOut(page: Page) {
  await page.context().clearCookies();
}

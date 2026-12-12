import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { seedDemoReceipts } from "../src/server/demo/receipts";
import { db, OWNER_EMAIL, signIn } from "./helpers";

/** Phase 5: spending, item corrections, suggestions and receipts, with made-up receipts. */
test.describe("receipts and spending", () => {
  test.beforeAll(async () => {
    await db.$executeRawUnsafe(`TRUNCATE "ReceiptLine","Receipt","ReceiptEmail","ItemInfo","GmailConnection" CASCADE`);
    await seedDemoReceipts(db, fs.readFileSync(path.resolve("prisma/seed/demo/publix-receipt.txt"), "utf8"));
  });

  test("spend by category and detail, fix an item, add a due item, read a receipt", async ({ page }) => {
    await signIn(page, OWNER_EMAIL, "Owner");
    await page.getByRole("link", { name: "Spending" }).click();
    await expect(page.locator(".stat").first()).toContainText("$");
    await expect(page.locator(".mbar")).toHaveCount(6);

    // "Where it went" opens as a flow (Sankey); clicking a category zooms into its details and items.
    const sankey = page.locator(".sankey");
    await expect(sankey).toContainText("Meat");
    await sankey.getByRole("button", { name: /^Meat,/ }).click();
    await expect(sankey.locator(".crumbs")).toContainText("Meat");
    await expect(sankey).toContainText("Chicken breast");
    await sankey.getByRole("button", { name: "All groceries" }).click();
    await page.getByRole("link", { name: "List", exact: true }).click();
    await page.locator(".share").getByRole("link", { name: "Meat" }).click();
    await expect(page.locator("h2")).toContainText("Meat");
    await expect(page.locator(".share")).toContainText("Chicken");
    await expect(page.locator(".share")).toContainText("Beef");

    await page.locator(".subtabs").getByRole("link", { name: "Items" }).click();
    // Items are grouped by category; a category opens to show its items.
    await expect(page.locator('[data-item="chicken breast"]')).toHaveCount(0);
    await page.getByRole("button", { name: /^Meat/ }).click();
    await expect(page.locator('[data-item="chicken breast"]')).toBeVisible();
    await page.getByLabel("Search items").fill("chicken"); // searching opens every matching category
    const row = page.locator('[data-item="chicken breast"]');
    await expect(row).toContainText("ago");
    await expect(row).toContainText("guess");
    await row.getByRole("button", { name: "Fix Chicken breast" }).click();
    const form = page.locator('[data-edit="chicken breast"]');
    await form.locator("input").first().fill("Chicken breasts, boneless");
    await form.getByRole("button", { name: "Save" }).click();
    const fixed = page.locator('[data-item="chicken breasts, boneless"]');
    await expect(fixed).toBeVisible();
    await expect(fixed).not.toContainText("guess");

    await page.locator(".subtabs").getByRole("link", { name: "Suggestions" }).click();
    const due = page.locator("[data-due]").first();
    await expect(due).toContainText("Usually every");
    await due.getByRole("button", { name: "+ Add to list" }).click();
    await expect(due.getByRole("button", { name: "On the list ✓" })).toBeVisible();

    await page.locator(".subtabs").getByRole("link", { name: "Receipts" }).click();
    await expect(page.locator("#gmail")).toContainText("GOOGLE_CLIENT_ID");
    await page.locator("[data-receipt] a.t").first().click();
    await expect(page.locator("table.receipt")).toContainText("Sample Lager 6Pk");
    await expect(page.locator("table.receipt tfoot")).toContainText("$54.74");
  });

  test("editors and signed-out visitors can't see spending", async ({ page }) => {
    expect((await page.goto("/admin/spending"))!.url()).toMatch(/\/signin/);
    await signIn(page, "editor-receipts@example.invalid", "Editor");
    expect((await page.goto("/admin/spending"))!.status()).toBe(404);
    await expect(page.getByRole("link", { name: "Spending" })).toHaveCount(0);
  });
});

test("the privacy page is public and says payment details aren't kept", async ({ page }) => {
  const res = await page.goto("/privacy");
  expect(res!.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Privacy" })).toBeVisible();
  await expect(page.locator(".policy")).toContainText("read-only");
  await expect(page.locator(".policy")).toContainText("Limited Use");
});

import { expect, test } from "@playwright/test";

test.describe("browse", () => {
  test("category grid, prev/next, arrow keys, deep links", async ({ page, isMobile }) => {
    await page.goto("/r/burgers");
    await expect(page.locator("#card h2")).toHaveText("Homemade Beef Burgers");
    await page.locator("#browse").getByRole("button", { name: "Arroz con Pollo" }).click();
    await expect(page.locator("#card h2")).toHaveText("Arroz con Pollo");
    await expect(page).toHaveURL(/\/r\/arroz-con-pollo$/);
    await page.locator("#next").click();
    await expect(page.locator("#card h2")).toHaveText("Lemon Pepper Wings");
    await page.locator("#prev").click();
    await expect(page.locator("#card h2")).toHaveText("Arroz con Pollo");
    if (!isMobile) {
      await page.keyboard.press("ArrowLeft");
      await expect(page.locator("#card h2")).toHaveText("Chicken, Rice & Beans");
      await page.keyboard.press("ArrowLeft"); // wraps to the last recipe
      await expect(page.locator("#card h2")).toHaveText("Reverse Sear Steak");
    } else {
      await expect(page.locator("#count")).toHaveText("2 / 16");
    }
  });

  test("search finds ingredients and steps", async ({ page }) => {
    await page.goto("/");
    await page.locator("#q").fill("sazon");
    await expect(page.locator("#results button").first()).toContainText("Arroz con Pollo");
    await page.locator("#q").press("Enter");
    await expect(page.locator("#card h2")).toHaveText("Arroz con Pollo");
    await page.locator("#q").fill("zzzz-nothing");
    await expect(page.locator("#results")).toContainText('No recipes match "zzzz-nothing".');
  });

  test("home restores the last recipe viewed", async ({ page }) => {
    await page.goto("/r/gumbo");
    await page.goto("/");
    await expect(page.locator("#card h2")).toHaveText("Tony's Easy Gumbo");
  });
});

test("check-off ingredients, steps, and Mark all", async ({ page }) => {
  await page.goto("/r/burgers");
  const first = page.locator(".ing").first();
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "false");
  const group = page.locator(".group").first();
  await group.getByRole("button", { name: "Mark all" }).click();
  for (const b of await group.locator(".ing").all()) await expect(b).toHaveAttribute("aria-pressed", "true");
  await expect(group.locator(".markall")).toHaveText("Undo");
  const step = page.locator(".step").nth(2);
  await step.click();
  await expect(step).toHaveAttribute("aria-pressed", "true");
});

test("shopping list: pick, combine, cross off, persist, clear", async ({ page }) => {
  await page.goto("/r/burgers");
  await page.locator("#addList").click();
  await expect(page.locator("#addList")).toHaveText("✓ On shopping list");
  await expect(page.locator("#shopBadge")).toHaveText("1");
  await page.locator("#tabShop").click();
  await expect(page).toHaveURL(/\/shopping$/);
  await page.locator('#choose button[data-id="korean-beef"]').click();
  await page.locator('#choose button[data-id="pot-roast"]').click();
  await expect(page.locator("#pickCount")).toHaveText("3 selected");
  const garlic = page.locator('.item[data-key="produce|Garlic"]');
  await expect(garlic.locator(".amt")).toHaveText("12 cloves");
  await expect(garlic.locator(".from")).toHaveText("Korean Beef Bowl, Classic Red Wine Pot Roast");
  await expect(page.locator('.item[data-key="spices|Kosher salt"] .amt')).toHaveText("1 tbsp + 1 tsp");
  await garlic.click();
  await expect(garlic).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.locator('.item[data-key="produce|Garlic"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('#choose button[data-id="household"]').click();
  await expect(page.locator('.cat[data-cat="hh:Paper Goods"]')).toContainText("Toilet paper");
  await expect(page.locator("#slackOpen")).toHaveCount(0); // not signed in
  await page.locator("#clearList").click();
  await expect(page.locator("#shopList")).toContainText("Pick one or more recipes above");
  await expect(page.locator("#shopBadge")).toBeHidden();
});

test("owner sign-in gates household edits; reminder saves", async ({ page, request }) => {
  const denied = await request.put("/api/household", { data: {}, headers: { Origin: "http://localhost:3100" } });
  expect(denied.status()).toBe(401);
  await page.goto("/unlock");
  await page.getByLabel("Owner key").fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".status.err")).toHaveText("That key didn't match.");
  await page.getByLabel("Owner key").fill("e2e-owner-key");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/shopping$/);
  await page.locator("#remAdd").fill("Dog food");
  await page.locator("#remAddForm button").click();
  await page.locator("#remRepeat").selectOption("weekly");
  await page.locator("#remDay").selectOption("0");
  await page.locator("#remSave").click();
  await expect(page.locator("#remStatus")).toContainText("Saved. 3 items (Pet, Paper Goods)");
  await page.reload();
  await expect(page.locator("#remSummary")).toContainText("every Sunday around 9:00 AM");
  // restore defaults for the other project
  await page.getByRole("button", { name: "Remove Dog food" }).click();
  await page.locator("#remRepeat").selectOption("monthly");
  await page.locator("#remSave").click();
  await expect(page.locator("#remStatus")).toContainText("Saved.");
});

test("cron endpoint requires the secret", async ({ request }) => {
  expect((await request.post("/api/cron/reminder")).status()).toBe(401);
  const ok = await request.post("/api/cron/reminder", { headers: { Authorization: "Bearer e2e-cron" } });
  expect(ok.status()).toBeLessThan(600);
  expect(["not_due", "failed", "sent", "preview"]).toContain((await ok.json()).status);
});

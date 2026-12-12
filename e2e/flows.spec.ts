import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { OWNER_EMAIL, signIn } from "./helpers";

test.describe("browse", () => {
  test("recipe index, recipe page, back, deep links", async ({ page }) => {
    await page.goto("/r/burgers");
    await expect(page.locator("#card h2")).toHaveText("Homemade Beef Burgers");
    await page.locator("#back").click();
    await expect(page).toHaveURL(/\/$/);
    await page.locator("#browse").getByRole("link", { name: /Arroz con Pollo/ }).click();
    await expect(page.locator("#card h2")).toHaveText("Arroz con Pollo");
    await expect(page).toHaveURL(/\/r\/arroz-con-pollo$/);
    await page.goBack();
    await expect(page.locator("#browse")).toBeVisible();
    await page.goForward();
    await expect(page.locator("#card h2")).toHaveText("Arroz con Pollo");
    // No more prev/next flipping.
    await expect(page.locator("#next")).toHaveCount(0);
  });

  test("search finds ingredients and steps", async ({ page }) => {
    await page.goto("/");
    await page.locator("#q").fill("sazon");
    await expect(page.locator("#results button").first()).toContainText("Arroz con Pollo");
    await page.locator("#q").press("Enter");
    await expect(page.locator("#card h2")).toHaveText("Arroz con Pollo");
    await page.goto("/"); // the search box lives on the recipe index
    await page.locator("#q").fill("zzzz-nothing");
    await expect(page.locator("#results")).toContainText('No recipes match "zzzz-nothing".');
  });

  test("home opens on the recipe index; legacy #id links still open a recipe", async ({ page }) => {
    await page.goto("/r/gumbo");
    await page.goto("/");
    await expect(page.locator("#browse")).toBeVisible();
    await expect(page.locator("#card")).toHaveCount(0);
    await page.goto("/#gumbo");
    await expect(page.locator("#card h2")).toHaveText("Tony's Easy Gumbo");
    await expect(page).toHaveURL(/\/r\/gumbo$/);
  });

  test("phones show ingredients or steps, one at a time", async ({ page, isMobile }) => {
    test.skip(!isMobile, "phone layout only");
    await page.goto("/r/burgers");
    await expect(page.locator(".ing").first()).toBeVisible();
    await expect(page.locator(".step").first()).toBeHidden();
    await page.getByRole("tab", { name: "Steps" }).click();
    await expect(page.locator(".step").first()).toBeVisible();
    await expect(page.locator(".ing").first()).toBeHidden();
  });
});

test("check-off ingredients, steps, and Mark all", async ({ page, isMobile }) => {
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
  if (isMobile) await page.getByRole("tab", { name: "Steps" }).click();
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
  // With a recipe already on the list the picker starts folded away.
  await expect(page.locator("#choose")).toBeHidden();
  await page.locator("#pickToggle").click();
  await page.locator('#choose button[data-id="korean-beef"]').click();
  await page.locator('#choose button[data-id="pot-roast"]').click();
  await expect(page.locator("#pickCount")).toHaveText("3 selected");
  const garlic = page.locator('.item[data-key="produce|Garlic"]');
  await expect(garlic.locator(".amt")).toHaveText("12 cloves");
  await expect(garlic.locator(".from")).toHaveCount(0); // recipe names are hidden until asked for
  await page.locator("#showFrom").click();
  await expect(garlic.locator(".from")).toHaveText("Korean Beef Bowl, Classic Red Wine Pot Roast");
  // Pantry staples (salt, pepper, oil…) are left off unless included.
  const salt = page.locator('.item[data-key="spices|Kosher salt"]');
  await expect(salt).toHaveCount(0);
  await expect(page.locator("#stapleNote")).toContainText("Kosher salt");
  await page.locator("#showStaples").click();
  await expect(salt.locator(".amt")).toHaveText("1 tbsp + 1 tsp");
  await page.locator("#showStaples").click();
  await expect(salt).toHaveCount(0);
  // Mark another item as a staple; it leaves the list and stays a staple after a reload.
  const ketchup = page.locator('.item[data-key="sauces|Ketchup"]');
  await expect(ketchup).toBeVisible();
  await page.locator("#editItems").click();
  await page.getByRole("button", { name: "Pantry staple: Ketchup" }).click();
  await page.locator("#editItems").click();
  await expect(ketchup).toHaveCount(0);
  await expect(page.locator("#stapleNote")).toContainText("Ketchup");
  await garlic.click();
  await expect(garlic).toHaveAttribute("aria-pressed", "true");
  await expect(garlic).toBeHidden(); // crossed-off items fold into "Crossed off"
  await page.locator("#doneToggle").click();
  await expect(garlic).toBeVisible();
  await page.reload();
  await expect(page.locator('.item[data-key="produce|Garlic"]')).toHaveAttribute("aria-pressed", "true");
  // Servings: burgers serve 5; one more serving scales the buns 5 → 6.
  await expect(page.locator('.item[data-key="bakery|Burger buns"] .amt')).toHaveText("5");
  await page.getByRole("button", { name: "More servings of Homemade Beef Burgers" }).click();
  await expect(page.locator('#servings [data-recipe="burgers"] .sval')).toHaveText("serves 6");
  await expect(page.locator('.item[data-key="bakery|Burger buns"] .amt')).toHaveText("6");
  // A recipe without a single serving number gets a multiplier instead.
  await page.locator("#pickToggle").click();
  await page.locator('#choose button[data-id="gumbo"]').click();
  await page.getByRole("button", { name: "More servings of Tony's Easy Gumbo" }).click();
  await expect(page.locator('#servings [data-recipe="gumbo"] .sval')).toHaveText("serves 12–15");
  // Your own item, typed (no quick-add list when not signed in).
  await expect(page.locator("#quickItems")).toHaveCount(0);
  await page.locator("#addItem").fill("Trash bags");
  await page.locator("#addItemForm button").click();
  await expect(page.locator('.item[data-key="hh:Cleaning|Trash bags"]')).toBeVisible();
  await expect(page.locator("#shopBadge")).toHaveText("5");
  await page.reload();
  await expect(page.locator('#servings [data-recipe="burgers"] .sval')).toHaveText("serves 6");
  await expect(page.locator('.item[data-key="hh:Cleaning|Trash bags"]')).toBeVisible();
  await expect(page.locator("#slackOpen")).toHaveCount(0); // not signed in
  await expect(page.locator("#stapleNote")).toContainText("Ketchup");
  await page.locator("#clearList").click();
  await expect(page.locator("#shopList")).toContainText("Nothing here yet");
  await expect(page.locator("#shopBadge")).toBeHidden();
});

test("signed in, the list is shared between devices; quick-add items are remembered", async ({ page, browser, request }) => {
  const origin = { Origin: "http://localhost:3100" };
  expect((await request.get("/api/list")).status()).toBe(401);
  expect((await request.patch("/api/list", { data: { ops: [{ op: "clear" }] }, headers: origin })).status()).toBe(401);

  await signIn(page, OWNER_EMAIL, "Owner");
  await page.request.patch("/api/list", { data: { ops: [{ op: "clear" }] }, headers: origin });
  await page.goto("/shopping");
  // The legacy household items are the first quick-add items.
  await expect(page.locator("#quickItems")).toContainText("Toilet paper");
  await page.locator('#quickItems [data-quick="toilet paper"]').click();
  await expect(page.locator('#quickItems [data-quick="toilet paper"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('#choose button[data-id="burgers"]').click();
  await page.locator("#addItem").fill("Pantry test bouillon, pantry test rice");
  await page.locator("#addItemForm button").click();
  await expect(page.locator('#quickItems [data-quick="pantry test rice"]')).toBeVisible(); // remembered
  await page.locator('.item[data-key="bakery|Burger buns"]').click();

  // Another device (its own session) sees the same list.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, OWNER_EMAIL, "Owner");
  await other.goto("/shopping");
  await expect(other.locator('.item[data-key="hh:Paper Goods|Toilet paper"]')).toBeVisible();
  await expect(other.locator('.item[data-key="bakery|Burger buns"]')).toHaveAttribute("aria-pressed", "true");
  await expect(other.locator("#shopList")).toContainText("Pantry test bouillon");
  // A change there shows up here when the page is focused again.
  await other.locator("#editItems").click();
  await other.getByRole("button", { name: "Remove Pantry test rice" }).click();
  await expect(other.locator("#shopList")).not.toContainText("Pantry test rice");
  await page.reload();
  await expect(page.locator("#shopList")).not.toContainText("Pantry test rice");
  await other.context().close();

  // Forget the test items from the quick-add list and clear up.
  await page.locator("#editQuick").click();
  await page.getByRole("button", { name: "Forget Pantry test rice" }).click();
  await page.getByRole("button", { name: "Forget Pantry test bouillon" }).click();
  await page.locator("#editQuick").click();
  await expect(page.locator('#quickItems [data-quick="pantry test rice"]')).toHaveCount(0);
  await page.locator("#clearList").click();
  await expect(page.locator("#shopBadge")).toBeHidden();
  await page.reload();
  await expect(page.locator("#shopBadge")).toBeHidden();
});

test("recipe servings scale the ingredients and carry over to the list", async ({ page }) => {
  await page.goto("/r/burgers");
  const beef = page.locator(".ing").first();
  await expect(beef).toHaveText("2 lbs ground beef (80/20 blend)");
  for (let i = 0; i < 5; i++) await page.getByRole("button", { name: "More servings" }).click();
  await expect(page.locator("#cardServings .sval")).toHaveText("serves 10");
  await expect(beef).toHaveText("4 lbs ground beef (80/20 blend)");
  await expect(page.locator(".ing", { hasText: "Optional:" })).toContainText("*"); // no amount to scale
  await expect(page.locator("#scaleNote")).toBeVisible();
  await page.locator("#addList").click();
  await page.goto("/shopping");
  await expect(page.locator('#servings [data-recipe="burgers"] .sval')).toHaveText("serves 10");
  await expect(page.locator('.item[data-key="bakery|Burger buns"] .amt')).toHaveText("10");
  // The picker stays open while picking several recipes; Done closes it.
  await page.locator("#pickToggle").click();
  await page.locator('#choose button[data-id="trout"]').click();
  await page.locator('#choose button[data-id="gumbo"]').click();
  await expect(page.locator("#picker")).toBeVisible();
  await expect(page.locator('#choose button[data-id="gumbo"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator("#pickToggle").click();
  await expect(page.locator("#picker")).toBeHidden();
  await page.goto("/r/burgers");
  await expect(page.locator("#cardServings .sval")).toHaveText("serves 10"); // same as the list
  await page.locator("#resetServings").click();
  await expect(beef).toHaveText("2 lbs ground beef (80/20 blend)");
  await page.goto("/shopping");
  await page.locator("#clearList").click();
});

test("admin shows Add recipe, Recipes, Shopping groups and Spending; a group is picked like a recipe", async ({ page }, info) => {
  const name = `E2E Seasonings ${info.project.name}`;
  await signIn(page, OWNER_EMAIL, "Owner");
  await expect(page.locator(".admin-nav a")).toHaveText(["+ Add recipe", "Recipes", "Shopping groups", "Spending"]);
  await page.locator(".admin-nav a", { hasText: "Shopping groups" }).click();
  await page.getByLabel("New group name").fill(name);
  await page.getByRole("button", { name: "Create group" }).click();
  await page.getByLabel(`Add items to ${name}`).fill("Smoked sweet paprika, kosher salt");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByLabel("Section for Smoked sweet paprika")).toHaveValue("spices");

  await page.request.patch("/api/list", { data: { ops: [{ op: "clear" }] }, headers: { Origin: "http://localhost:3100" } });
  await page.goto("/shopping");
  await page.locator("#choose button", { hasText: name }).click();
  await expect(page.locator("#picker")).toBeVisible();
  await expect(page.locator('.item[data-key="spices|Smoked sweet paprika"]')).toBeVisible();
  // Picked on purpose, so a staple like salt stays on the list.
  await expect(page.locator('.item[data-key="spices|kosher salt"]')).toBeVisible();
  await expect(page.locator("#pickedGroups")).toContainText(name);
  await page.locator("#clearList").click();

  page.once("dialog", (d) => d.accept());
  await page.goto("/admin/groups");
  await page.locator(".group-card", { has: page.locator(`input[value="${name}"]`) }).getByRole("button", { name: "Delete group" }).click();
  await expect(page.locator(`input[value="${name}"]`)).toHaveCount(0);
});

test("a Slack DM to the bot adds to the shared list", async ({ page, request }) => {
  const post = (payload: unknown, signed = true) => {
    const body = JSON.stringify(payload);
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = "v0=" + createHmac("sha256", "e2e-slack").update(`v0:${ts}:${body}`).digest("hex");
    return request.post("/api/slack/events", {
      data: body,
      headers: { "Content-Type": "application/json", "X-Slack-Request-Timestamp": ts, "X-Slack-Signature": signed ? sig : "v0=bad" },
    });
  };
  expect((await post({ type: "url_verification", challenge: "abc" }, false)).status()).toBe(401);
  const ok = await post({ type: "url_verification", challenge: "abc" });
  expect(await ok.json()).toEqual({ challenge: "abc" });

  await signIn(page, OWNER_EMAIL, "Owner");
  await page.request.patch("/api/list", { data: { ops: [{ op: "clear" }] }, headers: { Origin: "http://localhost:3100" } });
  const dm = (user: string, text: string) => post({ type: "event_callback", event: { type: "message", channel_type: "im", channel: "D1", user, text } });
  expect((await dm("USOMEONEELSE", "add Pantry slack stranger")).status()).toBe(200);
  expect((await dm("UE2EOWNER", "add Pantry slack milk and pantry slack eggs to the list")).status()).toBe(200);
  await expect(async () => {
    await page.goto("/shopping");
    await expect(page.locator("#shopList")).toContainText("Pantry slack eggs", { timeout: 1000 });
  }).toPass();
  await expect(page.locator("#shopList")).toContainText("Pantry slack milk");
  await expect(page.locator("#shopList")).not.toContainText("stranger");

  // Clean up the shared list and the remembered quick-add items.
  await page.locator("#editQuick").click();
  await page.getByRole("button", { name: "Forget Pantry slack milk" }).click();
  await page.getByRole("button", { name: "Forget Pantry slack eggs" }).click();
  await page.locator("#clearList").click();
  await expect(page.locator("#shopBadge")).toBeHidden();
});

test("the reminder and household endpoints are gone", async ({ request }) => {
  expect((await request.post("/api/cron/reminder", { headers: { Authorization: "Bearer e2e-cron" } })).status()).toBe(404);
  expect((await request.post("/api/reminder/test")).status()).toBe(404);
  expect((await request.get("/api/household")).status()).toBe(404);
});

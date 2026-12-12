import { expect, test } from "@playwright/test";
import { db, OWNER_EMAIL, signIn } from "./helpers";

/** Views are shared state: each test removes what it creates so browse tests still see the plain flipbook. */
test.afterEach(async () => {
  await db.displayView.deleteMany({ where: { slug: { startsWith: "e2e-" } } });
  await db.tag.deleteMany({ where: { id: { startsWith: "e2e-" } } });
});

test("owner tags recipes, builds a gallery view and makes it the home page", async ({ page }, info) => {
  const tag = `E2E ${info.project.name}`;
  const tagId = `e2e-${info.project.name}`;
  const slug = `e2e-${info.project.name}-gallery`;
  await signIn(page, OWNER_EMAIL, "Owner", "Cole");

  await page.goto("/admin/views");
  await page.getByLabel("New tag").fill(tag);
  await page.getByRole("button", { name: "Add tag" }).click();
  await expect(page.getByRole("button", { name: `Delete tag ${tag}` })).toBeVisible();

  // Tag two recipes from the recipes list.
  await page.goto("/admin/recipes");
  for (const id of ["burgers", "trout"]) {
    const row = page.locator(`li[data-recipe="${id}"]`);
    await row.locator("summary").click();
    const box = row.getByRole("checkbox", { name: tag });
    await box.check();
    await expect(box).toBeChecked();
    await expect(box).toBeEnabled();
    await row.locator("summary").click();
  }
  expect(await db.recipeTag.count({ where: { tagId } })).toBe(2);

  // Build the view; the match count follows the filters.
  await page.goto("/admin/views");
  await page.getByRole("button", { name: "New view" }).click();
  await page.getByLabel("Name").fill(`E2E ${info.project.name} gallery`);
  await expect(page.getByLabel("Address")).toHaveValue(slug);
  await page.getByLabel("Layout").selectOption("gallery");
  await expect(page.getByTestId("match-count")).toHaveText("Shows 16 of 16 recipes");
  await page.getByRole("checkbox", { name: tag }).check();
  await expect(page.getByTestId("match-count")).toHaveText("Shows 2 of 16 recipes");
  await page.getByRole("radio", { name: "Sage" }).check();
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(page.getByRole("status")).toHaveText("View saved.");
  await expect(page.locator(`li[data-view="${slug}"]`)).toContainText("2 recipes");

  await page.goto(`/v/${slug}`);
  await expect(page.locator(".gtile")).toHaveCount(2);
  await expect(page.locator(".gtile strong")).toHaveText(["Blackened Cajun Trout with Rice & Green Beans", "Homemade Beef Burgers"]);
  await expect(page.locator(".viewtabs a[aria-current=page]")).toHaveText(`E2E ${info.project.name} gallery`);

  // Make it the home page, then undo.
  await page.goto("/admin/views");
  await page.locator(`li[data-view="${slug}"]`).getByRole("button", { name: "Edit" }).click();
  await page.getByRole("checkbox", { name: "Use as the home page" }).check();
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(page.locator(`li[data-view="${slug}"]`)).toContainText("Home page");
  await page.goto("/");
  await expect(page.locator(".gtile")).toHaveCount(2);

  page.once("dialog", (d) => d.accept());
  await page.goto("/admin/views");
  await page.locator(`li[data-view="${slug}"]`).getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(`li[data-view="${slug}"]`)).toHaveCount(0);
  await page.goto("/");
  await expect(page.locator("#browse")).toBeVisible(); // back to the recipe index
});

test("a view's address can't clash with another or a reserved word", async ({ page }) => {
  await signIn(page, OWNER_EMAIL, "Owner", "Cole");
  await page.goto("/admin/views");
  await page.getByRole("button", { name: "New view" }).click();
  await page.getByLabel("Name").fill("Admin");
  await page.getByRole("button", { name: "Save view" }).click();
  await expect(page.locator(".status.err")).toContainText("reserved");
});

test("compact list sorts, and the list view respects its time limit", async ({ page }, info) => {
  const slug = `e2e-${info.project.name}-quick`;
  await signIn(page, OWNER_EMAIL, "Owner", "Cole");
  const res = await page.request.post("/api/admin/views", {
    headers: { Origin: new URL(page.url()).origin },
    data: { name: "Quick", slug, layout: "list", filter: { maxMinutes: 30 }, sort: "time", options: {} },
  });
  expect(res.status()).toBe(201);
  await page.goto(`/v/${slug}`);
  const rows = page.locator(".rtable tbody tr");
  await expect(rows.first()).toContainText("20 min");
  const n = await rows.count();
  expect(n).toBeGreaterThan(1);
  for (let i = 0; i < n; i++) {
    const t = await rows.nth(i).locator("td").nth(3).innerText();
    expect(Number(t.match(/\d+/)?.[0])).toBeLessThanOrEqual(30);
  }
  await page.getByRole("button", { name: /Recipe/ }).click();
  await expect(page.locator(".rtable th").first()).toHaveAttribute("aria-sort", "ascending");
  const titles = await rows.locator("td:first-child").allInnerTexts();
  expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
});

test("cook mode steps through a recipe and runs a timer", async ({ page }) => {
  await page.clock.install();
  await page.goto("/r/trout/cook");
  await expect(page.getByText("Step 1 of 8")).toBeVisible();
  await expect(page.locator(".cook-text")).toContainText("Mix the paprika");
  for (let i = 0; i < 6; i++) await page.getByRole("button", { name: "Next →" }).click();
  await expect(page.getByText("Step 7 of 8")).toBeVisible();
  // The step's own time, "2–3 min": the timer uses the lower bound.
  await expect(page.locator(".cook-clock")).toHaveText("2:00");
  await page.getByRole("button", { name: "Start timer" }).click();
  await page.clock.runFor(30_000);
  await expect(page.locator(".cook-clock")).toHaveText("1:30");
  await page.getByRole("button", { name: "Ingredients" }).click();
  await expect(page.locator(".cook-drawer li").filter({ hasText: "2 trout fillets" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Next →" }).click();
  await expect(page.getByRole("button", { name: "Finish" })).toBeVisible();
});

test("print page lays out one card per recipe", async ({ page }) => {
  await page.goto("/r/burgers/print");
  await expect(page.locator(".pcard")).toHaveCount(1);
  await expect(page.locator(".pcard h2")).toHaveText("Homemade Beef Burgers");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".printbar")).toBeHidden();
  await expect(page.locator(".pcard")).toBeVisible();
});

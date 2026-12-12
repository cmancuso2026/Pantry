import { expect, test, type Browser, type Page } from "@playwright/test";

/** A fresh visitor: own browser context, tour already dismissed unless asked. */
async function visitor(browser: Browser, opts: { tour?: boolean } = {}): Promise<Page> {
  const ctx = await browser.newContext();
  if (!opts.tour) await ctx.addInitScript(() => localStorage.setItem("pantry_demo_tour", "done"));
  return ctx.newPage();
}

const queueRows = (p: Page) => p.locator("section.panel").filter({ hasText: "Review queue" }).locator(".admin-list > li");

test("two visitors at once don't see each other's changes, and reset restores the start", async ({ browser }) => {
  const a = await visitor(browser);
  const b = await visitor(browser);

  // Both start from the same template: 13 recipes, 7 queued suggestions.
  await Promise.all([a.goto("/admin/review"), b.goto("/admin/review")]);
  await expect(queueRows(a)).toHaveCount(7);
  await expect(queueRows(b)).toHaveCount(7);

  // A approves the typed Korean Beef Bowl and declines the duplicate salmon.
  await queueRows(a).filter({ hasText: "Korean Beef Bowl" }).getByRole("link").first().click();
  await a.getByRole("button", { name: "Approve", exact: true }).click();
  await a.waitForURL(/\/r\/korean-beef/);
  await expect(a.locator("#card h2")).toHaveText("Korean Beef Bowl");

  await a.goto("/admin/review");
  await queueRows(a).filter({ hasText: "Salmon Teriyaki" }).getByRole("link").first().click();
  await a.getByRole("button", { name: "Decline" }).click();
  await a.getByLabel("Note to the submitter (optional)").fill("We already have this one.");
  await a.getByRole("button", { name: "Decline" }).click();
  await a.waitForURL(/\/admin\/review$/);
  await expect(queueRows(a)).toHaveCount(5);

  // B, at the same time, still has everything.
  await b.reload();
  await expect(queueRows(b)).toHaveCount(7);
  expect((await b.goto("/r/korean-beef"))!.status()).toBe(404);

  // B makes their own change: an applied edit.
  await b.goto("/admin/review");
  await queueRows(b).filter({ hasText: "Blackened Cajun Trout" }).getByRole("link").first().click();
  await expect(b.getByRole("tab", { name: "Changes" })).toHaveAttribute("aria-selected", "true");
  await expect(b.locator(".diffview")).toContainText("Blackened Cajun Trout");
  await b.getByRole("button", { name: "Approve", exact: true }).click();
  await b.waitForURL(/\/r\/trout/);
  await expect(b.locator("#card h2")).toHaveText("Blackened Cajun Trout");
  await a.goto("/r/trout");
  await expect(a.locator("#card h2")).toHaveText("Blackened Cajun Trout with Rice & Green Beans");

  // A resets: back to the template. B is untouched.
  a.once("dialog", (d) => d.accept());
  await a.getByRole("button", { name: "Reset my demo" }).click();
  await a.waitForURL((u) => u.pathname === "/");
  await a.goto("/admin/review");
  await expect(queueRows(a)).toHaveCount(7);
  expect((await a.goto("/r/korean-beef"))!.status()).toBe(404);
  await b.goto("/r/trout");
  await expect(b.locator("#card h2")).toHaveText("Blackened Cajun Trout");
});

test("demo banner, tour and disabled features", async ({ browser }) => {
  const p = await visitor(browser, { tour: true });
  await p.goto("/");
  await expect(p.getByRole("region", { name: "Demo" })).toContainText("You're the owner here");
  const tour = p.getByRole("dialog", { name: "Demo tour" });
  await expect(tour).toContainText("1 of 4");
  await expect(p.locator("#browse")).toHaveClass(/tour-target/);
  await tour.getByRole("button", { name: "Next" }).click();
  await p.waitForURL(/\/admin\/review$/);
  await expect(tour).toContainText("The review queue");
  await tour.getByRole("button", { name: "Skip tour" }).click();
  await expect(tour).toHaveCount(0);
  await p.reload();
  await expect(p.getByRole("dialog", { name: "Demo tour" })).toHaveCount(0);

  // Everyone is the owner; no sign-out, no editor management.
  await expect(p.getByText("Signed in as Demo visitor · Owner")).toBeVisible();
  await expect(p.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await p.goto("/admin/users");
  await expect(p.getByText("Managing editors is turned off in the demo.")).toBeVisible();
  const res = await p.request.post("/api/admin/users", { data: { email: "x@example.invalid" }, headers: { Origin: new URL(p.url()).origin } });
  expect(res.status()).toBe(403);
});

test("a visitor's own suggestion lands only in their own queue", async ({ browser }) => {
  const a = await visitor(browser);
  const b = await visitor(browser);
  await a.goto("/suggest");
  await a.getByLabel("Your name").fill("Demo tester");
  await a.getByLabel("Paste or type a recipe").fill("A recipe typed for the demo test.");
  await a.getByRole("button", { name: "Read this recipe" }).click();
  await a.waitForURL(/\/suggest\/[a-z0-9]+/);
  await expect(a.locator('[data-path="title"]')).toHaveValue("TEST Card Rice", { timeout: 20_000 });
  await a.locator('[data-path="sourceLabel"]').fill("Demo test");
  await a.getByRole("button", { name: "Send to Cole" }).click();
  await expect(a.getByTestId("suggestion-status")).toContainText("in review");

  await a.goto("/admin/review");
  await expect(queueRows(a)).toHaveCount(8);
  await b.goto("/admin/review");
  await expect(queueRows(b)).toHaveCount(7);
});

test("the nightly reset needs the cron secret and drops every sandbox", async ({ browser, request }) => {
  const a = await visitor(browser);
  await a.goto("/admin/review");
  await queueRows(a).filter({ hasText: "Korean Beef Bowl" }).getByRole("link").first().click();
  await a.getByRole("button", { name: "Approve", exact: true }).click();
  await a.waitForURL(/\/r\/korean-beef/);

  expect((await request.post("/api/cron/demo-reset")).status()).toBe(401);
  const ok = await request.post("/api/cron/demo-reset", { headers: { Authorization: "Bearer demo-cron" } });
  expect(ok.status()).toBe(200);
  expect((await ok.json()).dropped).toBeGreaterThanOrEqual(1);

  await a.goto("/admin/review");
  await expect(queueRows(a)).toHaveCount(7);
});

test("Slack messages are switched off in the demo", async ({ request }) => {
  expect((await request.post("/api/slack/events", { data: { type: "url_verification", challenge: "x" } })).status()).toBe(404);
});

test("spending shows made-up receipts, and the demo never connects Gmail", async ({ browser }) => {
  const p = await visitor(browser);
  await p.goto("/admin/spending?tab=receipts");
  await expect(p.locator("#gmail")).toContainText("The demo doesn't read email");
  await expect(p.getByRole("link", { name: "Connect Gmail" })).toHaveCount(0);
  await expect(p.locator("[data-receipt]")).toHaveCount(11);
  expect((await p.request.get("/api/gmail/connect", { maxRedirects: 0 })).status()).toBe(403);
  expect((await p.request.post("/api/receipts/check", { headers: { Origin: "http://localhost:3200" } })).status()).toBe(403);
  await p.goto("/admin/spending?tab=ideas");
  await expect(p.locator("[data-due]").first()).toBeVisible();
});

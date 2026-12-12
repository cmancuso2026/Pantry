import sharp from "sharp";
import { expect, test } from "@playwright/test";
import { db, OWNER_EMAIL, signIn } from "./helpers";

const photo = () => sharp({ create: { width: 1200, height: 800, channels: 3, background: "#f4ead5" } }).jpeg().toBuffer();

test("logged-out visitor suggests a recipe; Cole requests changes, then approves", async ({ browser, isMobile }) => {
  test.slow();
  const who = isMobile ? "Maria M" : "Maria D";
  const visitor = await (await browser.newContext()).newPage();

  // Suggest from the home page
  await visitor.goto("/r/burgers");
  // The suggest buttons are hidden while Pantry isn't shared; the page still works.
  await expect(visitor.getByRole("link", { name: "Suggest a recipe" })).toHaveCount(0);
  await visitor.goto("/suggest");
  await visitor.getByLabel("Your name").fill(who);
  await visitor.getByLabel("Email (optional)").fill("maria@example.invalid");
  await visitor.getByTestId("photo-input").setInputFiles({ name: "card.jpg", mimeType: "image/jpeg", buffer: await photo() });
  await visitor.getByRole("button", { name: "Read this recipe" }).click();
  await visitor.waitForURL(/\/suggest\/[a-z0-9]+$/);
  const id = visitor.url().split("/").pop()!;

  // Sees the extracted card, with flags, and fixes it
  await expect(visitor.locator('[data-path="title"]')).toHaveValue("TEST Card Rice", { timeout: 20_000 });
  await expect(visitor.locator('[data-flag="extra"]')).toContainText("Not in source");
  await visitor.getByRole("button", { name: "Send to Cole" }).click();
  await expect(visitor.locator(".problems")).toContainText("Add a source");
  await visitor.locator('[data-path="sourceLabel"]').fill("Grandma's card");
  await visitor.getByLabel("Note to Cole (optional)").fill("TEST note from the visitor");
  await visitor.getByRole("button", { name: "Send to Cole" }).click();
  await expect(visitor.getByTestId("suggestion-status")).toContainText("Thanks, it's in review");

  // Cole sees it in the queue with a badge and the note
  const cole = await (await browser.newContext()).newPage();
  await signIn(cole, OWNER_EMAIL, "Owner");
  await cole.goto("/admin/review");
  await cole.locator(`[data-submission="${id}"] a`).click();
  await expect(cole.getByText("TEST note from the visitor")).toBeVisible();
  await cole.getByRole("button", { name: "Request changes" }).click();
  await cole.getByLabel("What should change?").fill("Please add the oven temperature.");
  await cole.getByRole("button", { name: "Send request" }).click();
  await cole.waitForURL(/\/admin\/review$/);
  await expect(cole.locator(`[data-submission="${id}"]`)).toContainText("Changes requested");

  // Visitor (same browser) sees the request, fixes, resends
  await visitor.reload();
  await expect(visitor.getByTestId("changes-requested")).toContainText("Please add the oven temperature.");
  await visitor.locator('[data-path="extra"]').fill("Oven 350°F");
  await visitor.getByRole("button", { name: "Send to Cole" }).click();
  await expect(visitor.getByTestId("suggestion-status")).toContainText("in review");

  // Cole approves with a change
  await cole.goto(`/admin/review/${id}`);
  await cole.locator('[data-path="serves"]').fill("5");
  await cole.getByRole("button", { name: "Approve with changes" }).click();
  await cole.waitForURL(/\/r\/test-card-rice/);
  const recipeId = new URL(cole.url()).pathname.split("/").pop()!;
  await expect(cole.locator(".card .pill").filter({ hasText: "Oven 350°F" })).toBeVisible();
  const rev = await db.recipeRevision.findFirstOrThrow({ where: { recipeId } });
  expect(rev.reason).toBe(`Added from photo suggested by ${who}; approved with changes by ${await db.user.findUniqueOrThrow({ where: { email: OWNER_EMAIL } }).then((u) => u.name ?? u.email)}`);

  await visitor.reload();
  await expect(visitor.getByTestId("suggestion-status")).toContainText("It's in!");
  // Another browser can't open the suggestion
  const stranger = await (await browser.newContext()).newPage();
  await stranger.goto(`/suggest/${id}`);
  await expect(stranger.getByRole("heading", { name: "Suggestion not found" })).toBeVisible();

  // keep the shared collection at 16 for the browse tests
  await cole.goto("/admin/recipes");
  await cole.locator(`[data-recipe="${recipeId}"]`).getByLabel("Status").selectOption("Archived");
  await expect.poll(async () => (await db.recipe.findUniqueOrThrow({ where: { id: recipeId } })).status).toBe("Archived");
});

test("visitor suggests an edit; Cole sees the diff and declines", async ({ browser }) => {
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/r/burgers");
  await expect(visitor.getByRole("link", { name: "Suggest an edit" })).toHaveCount(0); // hidden while Pantry isn't shared
  await visitor.goto("/suggest?recipe=burgers");
  await expect(visitor.getByRole("heading", { name: "Suggest an edit" })).toBeVisible();
  await visitor.getByLabel("Your name").fill("Pat");
  await visitor.getByRole("button", { name: "Start editing" }).click();
  await visitor.waitForURL(/\/suggest\/[a-z0-9]+$/);
  const id = visitor.url().split("/").pop()!;
  await visitor.locator('[data-path="serves"]').fill("TEST 7");
  await visitor.getByRole("button", { name: "+ Note" }).click();
  await visitor.getByLabel(/^Note \d+$/).last().fill("TEST suggested tip");
  await visitor.getByRole("tab", { name: "Changes" }).click();
  await expect(visitor.getByTestId("diff")).toContainText("TEST 7");
  await visitor.getByRole("button", { name: "Send to Cole" }).click();
  await expect(visitor.getByTestId("suggestion-status")).toContainText("in review");

  const cole = await (await browser.newContext()).newPage();
  await signIn(cole, OWNER_EMAIL, "Owner");
  await cole.goto(`/admin/review/${id}`);
  const diff = cole.getByTestId("diff");
  await expect(diff.locator(".d-changed").filter({ hasText: "Serves" })).toContainText("TEST 7");
  await expect(diff.locator(".d-added")).toContainText("TEST suggested tip");
  await cole.getByRole("button", { name: "Decline" }).click();
  await cole.getByLabel("Note to the submitter (optional)").fill("Thanks, keeping it as is.");
  await cole.getByRole("button", { name: "Decline" }).click();
  await cole.waitForURL(/\/admin\/review$/);
  // Recipe unchanged
  await cole.goto("/r/burgers");
  await expect(cole.locator(".card .pill").filter({ hasText: "TEST 7" })).toHaveCount(0);
  await visitor.reload();
  await expect(visitor.getByTestId("suggestion-status")).toContainText("Not added this time");
  await expect(visitor.getByTestId("suggestion-status")).toContainText("Thanks, keeping it as is.");
});

test("suggestion honeypot rejects bots", async ({ request }) => {
  const res = await request.post("/api/suggest", { multipart: { name: "Bot", website: "http://spam.example", text: "x" }, headers: { Origin: "http://localhost:3100" } });
  expect(res.status()).toBe(400);
});

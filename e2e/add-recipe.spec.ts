import sharp from "sharp";
import { expect, test } from "@playwright/test";
import { db, OWNER_EMAIL, signIn, signOut } from "./helpers";

/** A stand-in "card" photo. The fake AI (tests/fixtures/extraction-test-card.json) reads it. */
const cardPhoto = () => sharp({ create: { width: 2400, height: 1600, channels: 3, background: "#f4ead5" } }).jpeg().toBuffer();

test("admin pages require sign-in", async ({ page, request }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/signin$/);
  expect((await request.post("/api/submissions", { multipart: { text: "x" }, headers: { Origin: "http://localhost:3100" } })).status()).toBe(401);
});

test("owner signs in with username and password; the session lasts 30 days", async ({ page }) => {
  await page.goto("/signin");
  await expect(page.getByRole("button", { name: "Email me a link" })).toHaveCount(0); // no email configured
  await page.getByLabel("Username").fill("owner-e2e");
  await page.getByLabel("Password").fill("wrong password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".status.err")).toHaveText("That username and password don't match.");
  await expect(page.getByLabel("Password")).toHaveValue("");

  await page.getByLabel("Password").fill("e2e password 123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/admin\/recipes$/);
  const cookie = (await page.context().cookies()).find((c) => c.name === "pantry_session")!;
  const days = (cookie.expires - Date.now() / 1000) / 86400;
  expect(days).toBeGreaterThan(29.9); // kept after the browser closes
  expect(days).toBeLessThanOrEqual(30);
  await expect(page.getByText(/Owner/).first()).toBeVisible();
  await signOut(page);
});

test("photo → review with flags → publish → original on the card → edit → history → restore", async ({ page, isMobile }) => {
  test.slow();
  const editor = `cole-${isMobile ? "m" : "d"}@example.invalid`;
  await signIn(page, editor, "Editor", "Cole");

  // Upload
  await page.goto("/admin/add");
  await page.getByTestId("photo-input").setInputFiles({ name: "card.jpg", mimeType: "image/jpeg", buffer: await cardPhoto() });
  await expect(page.getByRole("img", { name: "Photo 1" })).toBeVisible();
  await page.getByRole("button", { name: "Read this recipe" }).click();
  await page.waitForURL(/\/admin\/review\//);

  // Review: original on the left, flagged draft on the right
  await expect(page.getByRole("img", { name: "Original photo 1" })).toBeVisible();
  await expect(page.locator('[data-path="title"]')).toHaveValue("TEST Card Rice", { timeout: 20_000 });
  await expect(page.locator('[data-flag="extra"]')).toContainText("Not in source — fill in or leave blank.");
  await expect(page.locator('[data-flag="extra"]')).toContainText("Oven temperature isn't on the card");
  await expect(page.locator('[data-flag="steps.1.timer"]')).toContainText("Baking time isn't on the card");
  await expect(page.locator('[data-flag="groups.1.ingredients.0.displayText"]')).toContainText("Hard to read (40% sure)");
  await expect(page.locator('[data-flag="categoryId"]')).toContainText("AI's guess");
  await expect(page.locator('[data-flag="groups.0.name"]')).toContainText("AI's guess");
  await expect(page.getByTestId("unreadable")).toContainText("a smudged word after 'salt'");
  await expect(page.locator('[data-flag="notes.0"]')).toContainText("Hard to read (60% sure)");
  await expect(page.locator(".fl.f-unsure")).toHaveCount(2);
  // Transcribed text kept exactly
  await expect(page.locator('[data-path="groups.1.ingredients.0.displayText"]')).toHaveValue("1/2 tsp test salt");

  // Publishing needs a source first
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.locator(".problems")).toContainText("Add a source");

  await page.locator('[data-path="sourceLabel"]').fill("TEST card");
  await page.locator('[data-path="extra"]').fill("Oven 350°F");
  await expect(page.locator('[data-flag="extra"]')).toHaveCount(0); // editing clears the highlight
  await page.locator('[data-flag="groups.1.ingredients.0.displayText"]').getByRole("button", { name: "Looks right" }).click();
  await expect(page.locator(".fl.f-unsure")).toHaveCount(1);

  // Preview shows the card and its shopping lines
  await page.getByRole("tab", { name: "Preview" }).click();
  await expect(page.locator(".previewbox .card h2")).toHaveText("TEST Card Rice");
  await expect(page.locator(".previewbox .cat .name").first()).toBeVisible();
  await page.getByRole("tab", { name: "Edit" }).click();

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.locator(".stickybar .status.ok")).toHaveText("Draft saved.");
  await page.getByRole("button", { name: "Publish" }).click();
  await page.waitForURL(/\/r\/test-card-rice/);
  const recipeId = new URL(page.url()).pathname.split("/").pop()!;

  // Published card: original viewable
  await expect(page.locator(".card h2")).toHaveText("TEST Card Rice");
  await expect(page.locator(".card .pill").filter({ hasText: "Oven 350°F" })).toBeVisible();
  await page.getByText("View the original").click();
  const img = page.locator(".originals img");
  await expect(img).toBeVisible();
  expect(await img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth)).toBe(2000);

  // Revision exists
  const revs = await db.recipeRevision.findMany({ where: { recipeId } });
  expect(revs.map((r) => r.reason)).toEqual(["Added from photo by Cole"]);

  // Editor edits their recipe → new revision
  await page.goto(`/admin/recipes/${recipeId}/edit`);
  await page.locator('[data-path="description"]').fill("TEST edited description");
  await page.getByLabel("What changed (optional)").fill("Added a description");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(".stickybar .status.ok")).toHaveText("Saved as a new version.");

  await page.goto(`/admin/recipes/${recipeId}/history`);
  await expect(page.locator("[data-revision]")).toHaveCount(2);
  await expect(page.locator("[data-revision]").first()).toContainText("Added a description");
  await expect(page.locator("[data-revision]").first()).toContainText("Description: (blank) → “TEST edited description”");
  await expect(page.getByRole("button", { name: "Restore this version" })).toHaveCount(0); // owner only

  // Owner restores the first version
  await signOut(page);
  await signIn(page, OWNER_EMAIL, "Owner");
  await page.goto(`/admin/recipes/${recipeId}/history`);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Restore this version" }).click();
  await expect(page.locator("[data-revision]")).toHaveCount(3);
  await expect(page.locator("[data-revision]").first()).toContainText("Restored version from");
  await page.goto(`/r/${recipeId}`);
  await expect(page.locator(".card .desc")).toHaveText("");

  // Owner archives it (also keeps the shared e2e collection at 16 for the browse tests)
  await page.goto("/admin/recipes");
  await page.locator(`[data-recipe="${recipeId}"]`).getByLabel("Status").selectOption("Archived");
  await expect(page.locator(`[data-recipe="${recipeId}"]`).getByLabel("Status")).toHaveValue("Archived");
  await expect.poll(async () => (await db.recipe.findUniqueOrThrow({ where: { id: recipeId } })).status).toBe("Archived");
  expect((await page.goto(`/r/${recipeId}`))?.status()).toBe(404);
  // Archived recipe's original is no longer public
  await signOut(page);
  const mediaId = (await db.media.findFirstOrThrow({ where: { recipeId } })).id;
  expect((await page.request.get(`/media/${mediaId}`)).status()).toBe(404);
});

test("owner invites an editor and can turn off direct publishing", async ({ page, isMobile }) => {
  await signIn(page, OWNER_EMAIL, "Owner");
  await page.goto("/admin/users");
  const email = `dana-${isMobile ? "m" : "d"}@example.invalid`;
  await page.getByLabel("Editor email").fill(email);
  await page.getByLabel("Editor name").fill("Dana");
  await page.getByRole("button", { name: "Invite" }).click();
  await expect(page.locator(".status.ok")).toContainText(`Invite emailed to ${email}`);
  const row = page.locator(`[data-user="${email}"]`);
  await expect(row).toContainText("Editor");
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(row).toContainText("Removed");
  const box = page.getByRole("checkbox");
  await expect(box).toBeChecked();
  const saved = () => page.waitForResponse((r) => r.url().endsWith("/api/admin/settings") && r.request().method() === "PUT");
  try {
    await Promise.all([saved(), box.uncheck()]);
    await page.reload();
    await expect(page.getByRole("checkbox")).not.toBeChecked();
    await Promise.all([saved(), page.getByRole("checkbox").check()]);
  } finally {
    // Shared setting: never leave it off for the tests that follow.
    await db.setting.deleteMany({ where: { key: "editorsPublishDirectly" } });
  }
});

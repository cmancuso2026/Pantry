import { describe, expect, it } from "vitest";
import { buildSeedFile } from "../scripts/migrate-legacy";
import { ACCENTS, applyView, emptyView, ViewInputSchema } from "../src/lib/views";
import { LEGACY } from "./helpers";

const seed = buildSeedFile(LEGACY);
const R = seed.recipes;
const ids = (v: Parameters<typeof applyView>[2], tags: Record<string, string[]> = {}) => applyView(R, tags, v).map((r) => r.id);
const view = (patch: Partial<ReturnType<typeof emptyView>["filter"]>, sort: "collection" | "title" | "time" | "newest" = "collection") => ({ filter: { ...emptyView().filter, ...patch }, sort });

describe("saved view filters", () => {
  it("no filter keeps the collection order", () => expect(ids(view({}))).toEqual(R.map((r) => r.id)));
  it("category and tags", () => {
    expect(ids(view({ categories: ["seafood"] }))).toEqual(R.filter((r) => r.categoryId === "seafood").map((r) => r.id));
    expect(ids(view({ tags: ["weeknight"] }), { burgers: ["weeknight"], trout: ["other"] })).toEqual(["burgers"]);
  });
  it("max time uses the recipe's own time text; unknown times don't match", () => {
    const quick = ids(view({ maxMinutes: 30 }));
    expect(quick).toEqual(expect.arrayContaining(["burgers", "trout", "korean-beef", "garlic-butter-shrimp-pasta"]));
    expect(quick).not.toContain("pot-roast");
    expect(quick).not.toContain("gumbo"); // no time listed
  });
  it("contains ingredient and source", () => {
    expect(ids(view({ ingredient: "ghee" }))).toContain("arroz-con-pollo");
    const src = R[0]!.sourceLabel.slice(0, 5);
    expect(ids(view({ source: src.toUpperCase() }))).toContain(R[0]!.id);
  });
  it("sorts", () => {
    expect(ids(view({}, "title"))[0]).toBe([...R].sort((a, b) => a.title.localeCompare(b.title))[0]!.id);
    const t = ids(view({}, "time"));
    expect(t.indexOf("trout")).toBeLessThan(t.indexOf("pot-roast"));
    expect(t.at(-1)).toBe([...R].filter((r) => !r.time).sort((a, b) => a.title.localeCompare(b.title)).at(-1)!.id);
  });
  it("validates slugs and accents", () => {
    expect(ViewInputSchema.safeParse({ ...emptyView(), name: "Weeknight", slug: "Week Night" }).success).toBe(false);
    expect(ViewInputSchema.safeParse({ ...emptyView(), name: "Weeknight", slug: "weeknight", accent: "neon" }).success).toBe(false);
    expect(ViewInputSchema.safeParse({ ...emptyView(), name: "Weeknight", slug: "weeknight", accent: "sage" }).success).toBe(true);
  });
});

describe("accent palette is light and readable", () => {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  it.each(Object.entries(ACCENTS))("%s", (_k, a) => {
    expect(contrast(a.deep, "#FFFBF6")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(a.deep, a.tint)).toBeGreaterThanOrEqual(4.5);
    expect(lum(a.tint)).toBeGreaterThan(0.75); // light backgrounds only
  });
});

describe("views and tags service", async () => {
  const { afterAll, beforeAll } = await import("vitest");
  const { testDb, wipe } = await import("./helpers");
  const { seedDatabase } = await import("../prisma/seed");
  const svc = await import("../src/server/views");
  const db = testDb();
  const owner = { id: "o", email: "o@test", name: "Cole", role: "Owner" as const };
  const editor = { id: "e", email: "e@test", name: "Dana", role: "Editor" as const };
  beforeAll(async () => {
    await wipe(db);
    await seedDatabase(db, { log: false });
  });
  afterAll(() => db.$disconnect());

  it("creates views, keeps one default, enforces unique and reserved slugs, reorders", async () => {
    const a = await svc.saveView(db, owner, null, { ...emptyView(), name: "All", slug: "all", isDefault: true });
    const b = await svc.saveView(db, owner, null, { ...emptyView(), name: "Quick", slug: "quick", layout: "gallery", filter: { ...emptyView().filter, maxMinutes: 30 }, isDefault: true });
    let views = await svc.listViews(db);
    expect(views.map((v) => [v.slug, v.isDefault])).toEqual([["all", false], ["quick", true]]);
    await expect(svc.saveView(db, owner, null, { ...emptyView(), name: "Dup", slug: "quick" })).rejects.toMatchObject({ status: 409 });
    await expect(svc.saveView(db, owner, null, { ...emptyView(), name: "Admin", slug: "admin" })).rejects.toThrow("reserved");
    await expect(svc.saveView(db, editor, null, { ...emptyView(), name: "X", slug: "x" })).rejects.toMatchObject({ status: 403 });
    await svc.moveView(db, owner, b, -1);
    views = await svc.listViews(db);
    expect(views.map((v) => v.slug)).toEqual(["quick", "all"]);
    await svc.saveView(db, owner, a, { ...views[1]!, name: "Everything" });
    expect((await svc.listViews(db))[1]!.name).toBe("Everything");
    await svc.deleteView(db, owner, a);
    expect(await svc.listViews(db)).toHaveLength(1);
  });

  it("tags recipes without touching revisions", async () => {
    const revs = await db.recipeRevision.count();
    const t = await svc.createTag(db, owner, "Weeknight");
    expect(t.id).toBe("weeknight");
    await expect(svc.createTag(db, owner, "weeknight")).rejects.toMatchObject({ status: 409 });
    expect(await svc.setRecipeTags(db, owner, "burgers", ["weeknight", "nope"])).toEqual(["weeknight"]);
    expect((await svc.listTags(db))[0]!._count.recipes).toBe(1);
    expect(await db.recipeRevision.count()).toBe(revs);
    await svc.deleteTag(db, owner, "weeknight");
    expect(await db.recipeTag.count()).toBe(0);
  });
});

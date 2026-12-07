import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedDatabase } from "../prisma/seed";
import { lazyClient } from "../src/server/demo/lazy-client";
import { createSandboxManager, currentSandboxId, newSandboxId, runInSandbox, schemaOf, type SandboxManager } from "../src/server/demo/sandbox";
import { setRecipeTags, createTag } from "../src/server/views";
import { TEST_DB_URL, testDb, wipe } from "./helpers";

const owner = { id: "demo-owner", email: "demo@example.invalid", name: "Demo visitor", role: "Owner" as const };
let m: SandboxManager;
const template = testDb();

beforeAll(async () => {
  await wipe(template);
  await seedDatabase(testDb(), { log: false });
  m = createSandboxManager({ url: TEST_DB_URL, maxClients: 3 });
  await m.resetAll();
});

afterAll(async () => {
  await m.resetAll();
  await m.disconnectAll();
  await template.$disconnect();
});

describe("demo sandboxes", () => {
  it("gives each visitor their own copy of the template", async () => {
    const a = newSandboxId();
    const b = newSandboxId();
    await Promise.all([m.ensure(a), m.ensure(b)]);
    const da = m.clientFor(a);
    const db = m.clientFor(b);
    expect(await da.recipe.count()).toBe(16);
    expect(await db.recipe.count()).toBe(16);
    expect(await da.recipeRevision.count()).toBe(await template.recipeRevision.count());

    await createTag(da, owner, "Only in A");
    await da.recipe.update({ where: { id: "burgers" }, data: { title: "Changed in A" } });
    expect(await da.tag.count()).toBe(1);
    expect(await db.tag.count()).toBe(0);
    expect(await template.tag.count()).toBe(0);
    expect((await db.recipe.findUnique({ where: { id: "burgers" } }))!.title).toBe("Homemade Beef Burgers");
    expect((await template.recipe.findUnique({ where: { id: "burgers" } }))!.title).toBe("Homemade Beef Burgers");
  });

  it("copies enum columns and keeps them usable", async () => {
    const a = newSandboxId();
    await m.ensure(a);
    const d = m.clientFor(a);
    await d.recipe.update({ where: { id: "trout" }, data: { status: "Archived" } });
    expect(await d.recipe.count({ where: { status: "Published" } })).toBe(15);
  });

  it("builds a sandbox once when requests race", async () => {
    const a = newSandboxId();
    await Promise.all([m.ensure(a), m.ensure(a), m.ensure(a)]);
    expect(await m.clientFor(a).recipe.count()).toBe(16);
  });

  it("reset drops the visitor's changes", async () => {
    const a = newSandboxId();
    await m.ensure(a);
    await createTag(m.clientFor(a), owner, "Temporary");
    await m.reset(a);
    await m.ensure(a);
    expect(await m.clientFor(a).tag.count()).toBe(0);
    expect(await m.clientFor(a).recipe.count()).toBe(16);
  });

  it("expires sandboxes after 24 hours", async () => {
    const a = newSandboxId();
    await m.ensure(a);
    await template.$executeRawUnsafe(`UPDATE demo_sandbox SET created_at = now() - interval '25 hours' WHERE id = $1`, a);
    expect(await m.sweepExpired()).toBeGreaterThanOrEqual(1);
    const left = await template.$queryRawUnsafe<unknown[]>(`SELECT 1 FROM pg_namespace WHERE nspname = $1`, schemaOf(a));
    expect(left).toHaveLength(0);
  });

  it("routes a lazy client by the current sandbox, including array transactions", async () => {
    const a = newSandboxId();
    const b = newSandboxId();
    const lazy = lazyClient(async () => {
      const id = await currentSandboxId();
      if (!id) throw new Error("no sandbox");
      await m.ensure(id);
      return m.clientFor(id);
    });
    await runInSandbox(a, async () => {
      await createTag(lazy, owner, "Weeknight");
      expect(await setRecipeTags(lazy, owner, "burgers", ["weeknight"])).toEqual(["weeknight"]); // $transaction([...])
      const n = await lazy.$transaction(async (tx) => tx.recipeTag.count());
      expect(n).toBe(1);
    });
    await runInSandbox(b, async () => {
      expect(await lazy.recipeTag.count()).toBe(0);
    });
    await expect(lazy.recipe.count()).rejects.toThrow("no sandbox");
  });

  it("evicts old clients beyond the limit without breaking the sandbox", async () => {
    const ids = [newSandboxId(), newSandboxId(), newSandboxId(), newSandboxId()];
    for (const id of ids) await m.ensure(id);
    for (const id of ids) expect(await m.clientFor(id).category.count()).toBe(4);
  });

  it("keeps at most maxSandboxes, dropping the least recently seen", async () => {
    await m.resetAll();
    const small = createSandboxManager({ url: TEST_DB_URL, maxSandboxes: 2 });
    const [a, b, c] = [newSandboxId(), newSandboxId(), newSandboxId()];
    await small.ensure(a);
    await small.ensure(b);
    await template.$executeRawUnsafe(`UPDATE demo_sandbox SET last_seen_at = now() - interval '1 hour' WHERE id = $1`, a);
    await small.ensure(c);
    const ids = (await template.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM demo_sandbox WHERE ready ORDER BY id`)).map((r) => r.id);
    expect(ids.sort()).toEqual([b, c].sort());
    await small.disconnectAll();
  });
});

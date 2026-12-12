/** Phase 4: adding to the shopping list by Slack message. */
import { createHmac } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { parseListCommand } from "../src/lib/list-command";
import { buildSeedFile } from "../scripts/migrate-legacy";
import { seedDatabase } from "../prisma/seed";
import { changeList, getCatalog, getList } from "../src/server/shopping-list";
import { EMPTY_LIST } from "../src/lib/list";
import { handleListMessage, isOwnerMessage, verifySlackSignature } from "../src/server/slack-events";
import { LEGACY, testDb, wipe } from "./helpers";

describe("reading a message", () => {
  it.each([
    ["add Chicken, Rice, and Beans to the shopping list", { kind: "add", items: ["Chicken", "Rice", "Beans"] }],
    ["add milk and eggs", { kind: "add", items: ["Milk", "Eggs"] }],
    ["Milk and eggs.", { kind: "add", items: ["Milk", "Eggs"] }],
    ["put some chicken bouillon on the list", { kind: "add", items: ["Chicken bouillon"] }],
    ["we need paper towels", { kind: "add", items: ["Paper towels"] }],
    ["- salt\n- pepper", { kind: "add", items: ["Salt", "Pepper"] }],
    ["add milk, Milk", { kind: "add", items: ["Milk"] }],
    ["remove eggs from the list", { kind: "remove", items: ["Eggs"] }],
    ["got milk and eggs", { kind: "remove", items: ["Milk", "Eggs"] }],
    ["what's on the shopping list?", { kind: "show" }],
    ["list", { kind: "show" }],
    ["show me the list", { kind: "show" }],
    ["help", { kind: "help" }],
    ["<@U123> add rice", { kind: "add", items: ["Rice"] }],
    ["add", { kind: "help" }],
  ])("%j", (msg, want) => {
    expect(parseListCommand(msg)).toEqual(want);
  });
});

describe("Slack request checks", () => {
  const secret = "test-secret";
  const sign = (ts: string, body: string) => "v0=" + createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex");

  it("accepts Slack's signature and rejects anything else", () => {
    const body = '{"type":"event_callback"}';
    expect(verifySlackSignature(secret, "1000", body, sign("1000", body), 1010)).toBe(true);
    expect(verifySlackSignature(secret, "1000", body + " ", sign("1000", body), 1010)).toBe(false);
    expect(verifySlackSignature(secret, "1000", body, sign("1000", body), 1000 + 60 * 6)).toBe(false); // replayed late
    expect(verifySlackSignature("", "1000", body, sign("1000", body), 1010)).toBe(false);
    expect(verifySlackSignature(secret, null, body, null, 1010)).toBe(false);
  });

  it("only acts on Cole's own direct messages", () => {
    const msg = { type: "message", channel_type: "im", channel: "D1", user: "U1", text: "add milk" };
    expect(isOwnerMessage(msg, "U1")).toBe(true);
    expect(isOwnerMessage(msg, "D1")).toBe(true);
    expect(isOwnerMessage({ ...msg, user: "U2", channel: "D2" }, "U1")).toBe(false);
    expect(isOwnerMessage({ ...msg, bot_id: "B1" }, "U1")).toBe(false); // the bot's own reply
    expect(isOwnerMessage({ ...msg, subtype: "message_changed" }, "U1")).toBe(false);
    expect(isOwnerMessage({ ...msg, channel_type: "channel" }, "U1")).toBe(false);
    expect(isOwnerMessage(msg, "")).toBe(false);
  });
});

describe("changing the shared list from Slack", () => {
  const db = testDb();
  const seed = buildSeedFile(LEGACY);
  const data = { recipes: seed.recipes, storeCategories: seed.storeCategories };
  const say = (text: string) => handleListMessage(db, text, data, "https://pantry.test");
  beforeEach(async () => {
    await wipe(db);
    await seedDatabase(testDb(), { log: false });
  });
  afterAll(() => db.$disconnect());

  it("adds items in a sensible section and remembers them for quick-add", async () => {
    const reply = await say("add Toilet paper, Ground beef (80/20), and mystery item");
    expect(reply).toBe("Added to the shopping list: Toilet paper, Ground beef (80/20), Mystery item.\nhttps://pantry.test/shopping");
    expect((await getList(db)).items).toEqual([
      { name: "Toilet paper", section: "hh:Paper Goods" },
      { name: "Ground beef (80/20)", section: "meat" },
      { name: "Mystery item", section: "hh:Other" },
    ]);
    expect((await getCatalog(db)).map((c) => c.name)).toContain("Mystery item");
  });

  it("removes its own items, crosses off recipe items, and says what wasn't there", async () => {
    await changeList(db, [{ op: "toggleRecipe", id: "burgers" }]);
    await say("add milk");
    const reply = await say("remove milk, burger buns and caviar");
    expect(reply).toBe("Took off the list: Milk.\nCrossed off: Burger buns.\nNot on the list: Caviar.\nhttps://pantry.test/shopping");
    const s = await getList(db);
    expect(s.items).toEqual([]);
    expect(s.checked).toEqual(["bakery|Burger buns"]);
  });

  it("leaves pantry staples off what it shows", async () => {
    await changeList(db, [{ op: "toggleRecipe", id: "burgers" }]);
    const reply = await say("list");
    expect(reply).not.toContain("- Kosher salt");
    expect(reply).toContain("Left off as pantry staples:");
    expect(reply).toContain("Kosher salt");
  });

  it("shows what's left on the list", async () => {
    expect(await say("list")).toBe("The shopping list is empty.\nhttps://pantry.test/shopping");
    await say("add milk and eggs");
    const reply = await say("what's on the list?");
    expect(reply).toContain("Shopping list");
    expect(reply).toContain("- Milk");
    expect(reply).toContain("- Eggs");
  });

  it("answers help without changing anything", async () => {
    expect(await say("hi")).toContain("add chicken, rice, and beans");
    expect(await getList(db)).toEqual(EMPTY_LIST);
  });
});

/** Household reminder: schedule logic + a full cron run against the test DB (Slack stubbed). */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { localParts, reminderDue, reminderMessage } from "../src/lib/reminder";
import { runReminderCron, saveHousehold } from "../src/server/household";
import { sendSlack, toSlackMrkdwn } from "../src/server/slack";
import { seedDatabase } from "../prisma/seed";
import { testDb, wipe } from "./helpers";

const db = testDb();
const NY = "America/New_York";
afterAll(() => db.$disconnect());

describe("schedule logic (America/New_York)", () => {
  const monthly = { repeat: "monthly" as const, day: 1, time: "09:00", tz: NY, enabled: true };
  it("uses local time, including across DST", () => {
    expect(localParts(new Date("2026-12-01T14:00:00Z"), NY)).toMatchObject({ date: "2026-12-01", hhmm: "09:00", dom: 1 });
    expect(localParts(new Date("2026-07-01T13:00:00Z"), NY)).toMatchObject({ date: "2026-07-01", hhmm: "09:00" });
  });
  it("is due on the day once the time is reached, once per day", () => {
    expect(reminderDue(monthly, null, new Date("2026-12-01T13:59:00Z")).due).toBe(false); // 8:59
    expect(reminderDue(monthly, null, new Date("2026-12-01T14:00:00Z")).due).toBe(true); // 9:00
    expect(reminderDue(monthly, null, new Date("2026-12-01T20:00:00Z")).due).toBe(true); // late cron, same day
    expect(reminderDue(monthly, "2026-12-01", new Date("2026-12-01T20:00:00Z")).due).toBe(false);
    expect(reminderDue(monthly, null, new Date("2026-12-02T14:00:00Z")).due).toBe(false);
    expect(reminderDue({ ...monthly, enabled: false }, null, new Date("2026-12-01T14:00:00Z")).due).toBe(false);
  });
  it("weekly matches the weekday", () => {
    const weekly = { ...monthly, repeat: "weekly" as const, day: 0 }; // Sunday
    expect(reminderDue(weekly, null, new Date("2026-12-06T15:00:00Z")).due).toBe(true); // Sun 10:00
    expect(reminderDue(weekly, null, new Date("2026-12-07T15:00:00Z")).due).toBe(false); // Mon
  });
  it("message keeps the legacy wording", () => {
    expect(reminderMessage([{ name: "Toilet paper", group: "Paper Goods" }, { name: "Paper towels", group: "Paper Goods" }], "https://x/shopping")).toBe(
      "Restock reminder:\n- Paper Goods: toilet paper, paper towels\nShopping list: https://x/shopping",
    );
  });
});

describe("cron run (reminder fires)", () => {
  beforeEach(async () => {
    await wipe(db);
    await seedDatabase(testDb(), { log: false });
  });

  it("sends once when due, through the real Slack client with a stubbed HTTP layer", async () => {
    process.env.SLACK_BOT_TOKEN = "xoxb-test";
    process.env.SLACK_OWNER_DM_ID = "U000OWNER";
    const calls: { url: string; body: unknown }[] = [];
    const fakeFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
      if (String(url).includes("chat.postMessage")) return new Response(JSON.stringify({ ok: true, channel: "D1", ts: "1.2" }));
      return new Response(JSON.stringify({ ok: true, permalink: "https://slack.test/archives/D1/p12" }));
    }) as unknown as typeof fetch;
    const send = (ch: string | null, text: string) => sendSlack(ch, text, fakeFetch);
    const at9 = new Date("2026-12-01T14:05:00Z");

    const first = await runReminderCron(db, at9, send, "https://pantry.test/shopping");
    expect(first.status).toBe("sent");
    const post = calls.find((c) => c.url.includes("chat.postMessage"))!;
    expect(post.body).toMatchObject({ channel: "U000OWNER", text: expect.stringContaining("- Paper Goods: toilet paper, paper towels") });

    const second = await runReminderCron(db, new Date("2026-12-01T14:20:00Z"), send, "https://pantry.test/shopping");
    expect(second.status).toBe("not_due");
    expect(calls.filter((c) => c.url.includes("chat.postMessage"))).toHaveLength(1);
    expect((await db.reminder.findUnique({ where: { id: "household" } }))?.lastSentKey).toBe("2026-12-01");
  });

  it("releases the claim when Slack fails so the next run retries", async () => {
    const failing = async () => ({ ok: false as const, error: "boom" });
    const r = await runReminderCron(db, new Date("2026-12-01T14:05:00Z"), failing, "u");
    expect(r.status).toBe("failed");
    expect((await db.reminder.findUnique({ where: { id: "household" } }))?.lastSentKey).toBeNull();
  });

  it("uses saved items, destination and schedule", async () => {
    await saveHousehold(db, [{ name: "Diapers", group: "Baby" }], { repeat: "weekly", day: 0, time: "08:30", tz: NY, destinationId: "C123", destinationName: "#home", enabled: true });
    const sent: [string | null, string][] = [];
    const r = await runReminderCron(db, new Date("2026-12-06T13:31:00Z"), async (c, t) => (sent.push([c, t]), { ok: true, sent: true, channel: c ?? "" }), "u");
    expect(r.status).toBe("sent");
    expect(sent).toEqual([["C123", "Restock reminder:\n- Baby: diapers\nShopping list: u"]]);
  });

  it("demo mode never calls Slack", async () => {
    process.env.DEMO_MODE = "true";
    const f = vi.fn() as unknown as typeof fetch;
    const r = await sendSlack(null, "**hi**", f);
    delete process.env.DEMO_MODE;
    expect(f).not.toHaveBeenCalled();
    expect(r).toMatchObject({ ok: true, sent: false, preview: { text: "*hi*" } });
    expect(toSlackMrkdwn("**A** and **B**")).toBe("*A* and *B*");
  });
});

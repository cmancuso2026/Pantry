/** The Slack client (HTTP stubbed). */
import { describe, expect, it, vi } from "vitest";
import { sendSlack, toSlackMrkdwn } from "../src/server/slack";

describe("Slack client", () => {
  it("posts to the owner DM by default and fetches a permalink", async () => {
    process.env.SLACK_BOT_TOKEN = "xoxb-test";
    process.env.SLACK_OWNER_DM_ID = "U000OWNER";
    const calls: { url: string; body: unknown }[] = [];
    const fakeFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
      if (String(url).includes("chat.postMessage")) return new Response(JSON.stringify({ ok: true, channel: "D1", ts: "1.2" }));
      return new Response(JSON.stringify({ ok: true, permalink: "https://slack.test/archives/D1/p12" }));
    }) as unknown as typeof fetch;
    const r = await sendSlack(null, "Shopping list", fakeFetch);
    expect(r).toMatchObject({ ok: true, sent: true, channel: "U000OWNER", permalink: "https://slack.test/archives/D1/p12" });
    expect(calls.find((c) => c.url.includes("chat.postMessage"))!.body).toMatchObject({ channel: "U000OWNER", text: "Shopping list" });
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

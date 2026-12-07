/**
 * Slack Events API: Cole's DMs to the Pantry bot change the shared shopping list.
 * Slack wants an answer within 3 seconds, so the work runs after the response.
 */
import { after } from "next/server";
import { prisma } from "@/server/db";
import { getAppData } from "@/server/data";
import { env } from "@/server/env";
import { error, json } from "@/server/http";
import { sendSlack } from "@/server/slack";
import { handleListMessage, isOwnerMessage, verifySlackSignature, type SlackMessageEvent } from "@/server/slack-events";

export async function POST(req: Request) {
  // Demo mode never talks to Slack.
  if (env.demo) return error("Not found", 404);
  if (!env.slackSigningSecret) return error("Slack messages aren't set up (SLACK_SIGNING_SECRET missing).", 503);
  const body = await req.text();
  if (!verifySlackSignature(env.slackSigningSecret, req.headers.get("x-slack-request-timestamp"), body, req.headers.get("x-slack-signature"))) {
    return error("Bad signature", 401);
  }
  let payload: { type?: string; challenge?: string; event?: SlackMessageEvent };
  try {
    payload = JSON.parse(body);
  } catch {
    return error("Bad JSON", 400);
  }
  if (payload.type === "url_verification") return json({ challenge: payload.challenge ?? "" });
  // Slack resends when it thinks we were slow; the first delivery already did the work.
  if (req.headers.get("x-slack-retry-num")) return json({ ok: true });
  const ev = payload.event;
  if (payload.type === "event_callback" && isOwnerMessage(ev, env.slackOwnerDm)) {
    const channel = ev.channel ?? null;
    const text = ev.text;
    after(async () => {
      let reply: string;
      try {
        const data = await getAppData();
        reply = await handleListMessage(prisma, text, data, env.appUrl);
      } catch (e) {
        console.error(JSON.stringify({ evt: "slack.list_failed", error: (e as Error).message }));
        reply = "Sorry, I couldn't change the shopping list just now. Try again in a minute.";
      }
      const sent = await sendSlack(channel, reply);
      if (!sent.ok) console.error(JSON.stringify({ evt: "slack.reply_failed", error: sent.error }));
    });
  }
  return json({ ok: true });
}

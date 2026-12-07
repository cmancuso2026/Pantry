/**
 * Slack via a bot token (server-side only). In DEMO_MODE nothing is sent: callers
 * get a preview of the message instead (CLAUDE.md / SPEC §10).
 */
import { env } from "./env";

export type SlackResult =
  | { ok: true; sent: true; channel: string; permalink?: string }
  | { ok: true; sent: false; preview: { channel: string; text: string }; reason: string }
  | { ok: false; error: string };

/** Slack mrkdwn uses *bold*; the shared list text uses **bold**. */
export const toSlackMrkdwn = (text: string) => text.replace(/\*\*(.+?)\*\*/g, "*$1*");

async function slackApi<T>(method: string, body: Record<string, unknown>, fetchImpl: typeof fetch = fetch, read = false): Promise<T> {
  const auth = { Authorization: `Bearer ${env.slackToken}` };
  const res = read
    ? // Read methods take query parameters, not JSON bodies.
      await fetchImpl(`https://slack.com/api/${method}?${new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)]))}`, { headers: auth })
    : await fetchImpl(`https://slack.com/api/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8", ...auth },
        body: JSON.stringify(body),
      });
  if (!res.ok) throw new Error(`Slack HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function slackConfigured() {
  return !!env.slackToken && !!env.slackOwnerDm;
}

export async function sendSlack(channelId: string | null, text: string, fetchImpl: typeof fetch = fetch): Promise<SlackResult> {
  const channel = channelId || env.slackOwnerDm;
  const msg = toSlackMrkdwn(text);
  if (env.demo) return { ok: true, sent: false, preview: { channel: channel || "(owner DM)", text: msg }, reason: "Demo mode: Slack is not called." };
  if (!env.slackToken) return { ok: false, error: "Slack isn't set up yet (SLACK_BOT_TOKEN missing)." };
  if (!channel) return { ok: false, error: "No Slack destination (SLACK_OWNER_DM_ID missing)." };
  try {
    const r = await slackApi<{ ok: boolean; error?: string; channel?: string; ts?: string }>(
      "chat.postMessage",
      { channel, text: msg, unfurl_links: false },
      fetchImpl,
    );
    if (!r.ok) return { ok: false, error: `Slack reported a problem: ${r.error ?? "unknown"}` };
    let permalink: string | undefined;
    if (r.channel && r.ts) {
      const p = await slackApi<{ ok: boolean; permalink?: string }>("chat.getPermalink", { channel: r.channel, message_ts: r.ts }, fetchImpl, true).catch(() => null);
      permalink = p?.ok ? p.permalink : undefined;
    }
    return { ok: true, sent: true, channel, permalink };
  } catch (e) {
    return { ok: false, error: `Slack didn't answer: ${(e as Error).message}` };
  }
}

export async function searchChannels(words: string[]): Promise<{ id: string; name: string }[]> {
  if (env.demo || !env.slackToken) return [];
  const found: { id: string; name: string }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 5; page++) {
    const r = await slackApi<{ ok: boolean; channels?: { id: string; name: string; is_archived?: boolean }[]; response_metadata?: { next_cursor?: string } }>(
      "conversations.list",
      { types: "public_channel,private_channel", exclude_archived: true, limit: 200, ...(cursor ? { cursor } : {}) },
      fetch,
      true,
    );
    if (!r.ok) break;
    for (const c of r.channels ?? []) {
      if (words.every((w) => c.name.toLowerCase().includes(w.toLowerCase()))) found.push({ id: c.id, name: "#" + c.name });
    }
    cursor = r.response_metadata?.next_cursor || undefined;
    if (!cursor || found.length >= 10) break;
  }
  return found.slice(0, 10);
}

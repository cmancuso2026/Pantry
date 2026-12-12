/**
 * Slack → shopping list: Cole DMs the Pantry bot and the shared list changes.
 * Requests are checked with SLACK_SIGNING_SECRET; only Cole's own messages count.
 * (No "server-only" import so tests can drive it.)
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { parseListCommand } from "../lib/list-command";
import { factorsOf, listExtras } from "../lib/list";
import { listGroups } from "./shop-groups";
import { ADDED_LABEL, buildList, guessSection, listText, splitStaples } from "../lib/shopping";
import type { RecipeSnapshot, StoreCategory } from "../lib/recipe/schema";
import { changeList, getCatalog, getList } from "./shopping-list";

/** Slack's v0 request signature, with a 5-minute window against replays. */
export function verifySlackSignature(
  secret: string,
  timestamp: string | null,
  body: string,
  signature: string | null,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!secret || !timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > 60 * 5) return false;
  const expected = "v0=" + createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface SlackMessageEvent {
  type?: string;
  channel?: string;
  channel_type?: string;
  user?: string;
  text?: string;
  bot_id?: string;
  subtype?: string;
}

/** A plain direct message from Cole (not the bot's own reply, not an edit). */
export function isOwnerMessage(ev: SlackMessageEvent | undefined, ownerDm: string): ev is SlackMessageEvent & { text: string } {
  if (!ev || ev.type !== "message" || ev.channel_type !== "im") return false;
  if (ev.bot_id || ev.subtype || typeof ev.text !== "string") return false;
  return !!ownerDm && (ev.channel === ownerDm || ev.user === ownerDm);
}

const HELP =
  "I keep the Pantry shopping list. Try:\n" +
  "• add chicken, rice, and beans\n" +
  "• milk and eggs\n" +
  "• remove eggs\n" +
  "• list";

const join = (names: string[]) => names.join(", ");

/** Applies one message to the shared list and returns the reply to post. */
export async function handleListMessage(
  db: PrismaClient,
  text: string,
  data: { recipes: RecipeSnapshot[]; storeCategories: StoreCategory[] },
  appUrl: string,
): Promise<string> {
  const cmd = parseListCommand(text);
  const link = `\n${appUrl}/shopping`;
  if (cmd.kind === "help") return HELP;

  const [current, groups] = await Promise.all([getList(db), listGroups(db)]);
  const { extras, keepFrom } = listExtras(current, groups, ADDED_LABEL);
  const build = (s: typeof current) =>
    buildList(
      s.recipes.map((r) => r.id),
      data.recipes,
      data.storeCategories,
      [],
      { factors: factorsOf(s), extras },
    );

  if (cmd.kind === "show") {
    const all = build(current);
    const { cats, hidden } = current.showStaples ? { cats: all, hidden: [] } : splitStaples(all, current.staples, keepFrom);
    const out = listText(true, cats, current.recipes.map((r) => r.id), data.recipes, current.checked, {
      factors: factorsOf(current),
      addedCount: current.items.length,
      groupNames: groups.filter((g) => current.groups.includes(g.id)).map((g) => g.name),
    });
    const note = hidden.length ? `\n_Left off as pantry staples: ${join(hidden.map((i) => i.name))}._` : "";
    return (out || "The shopping list is empty.") + note + link;
  }

  if (cmd.kind === "add") {
    const catalog = await getCatalog(db);
    const items = cmd.items.map((name) => ({ name, section: guessSection(name, catalog, data.recipes) }));
    await changeList(db, [{ op: "addItems", items }]);
    return `Added to the shopping list: ${join(cmd.items)}.` + link;
  }

  // Remove: your own items come off the list; recipe items get crossed off.
  const want = new Set(cmd.items.map((n) => n.toLowerCase()));
  const own = current.items.filter((i) => want.has(i.name.toLowerCase())).map((i) => i.name);
  const fromRecipes = build(current)
    .flatMap((c) => c.items)
    .filter((i) => want.has(i.name.toLowerCase()) && !own.some((o) => o.toLowerCase() === i.name.toLowerCase()));
  const ops: Parameters<typeof changeList>[1] = [];
  if (own.length) ops.push({ op: "removeItems", names: own });
  if (fromRecipes.length) ops.push({ op: "setChecked", keys: fromRecipes.map((i) => i.key), on: true });
  if (ops.length) await changeList(db, ops);
  const found = new Set([...own, ...fromRecipes.map((i) => i.name)].map((n) => n.toLowerCase()));
  const missing = cmd.items.filter((n) => !found.has(n.toLowerCase()));
  const parts: string[] = [];
  if (own.length) parts.push(`Took off the list: ${join(own)}.`);
  if (fromRecipes.length) parts.push(`Crossed off: ${join([...new Set(fromRecipes.map((i) => i.name))])}.`);
  if (missing.length) parts.push(`Not on the list: ${join(missing)}.`);
  return parts.join("\n") + link;
}

/** Household items + restock reminder (no "server-only" so tests can use it). */
import type { PrismaClient } from "@prisma/client";
import { HOUSEHOLD_GROUPS, type HouseholdItem } from "../lib/recipe/schema";
import { reminderDue, reminderMessage, type ReminderSettings } from "../lib/reminder";
import type { SlackResult } from "./slack";

const asGroup = (g: string): HouseholdItem["group"] => ((HOUSEHOLD_GROUPS as readonly string[]).includes(g) ? (g as HouseholdItem["group"]) : "Other");

export async function getHousehold(db: PrismaClient): Promise<{ items: HouseholdItem[]; reminder: ReminderSettings }> {
  const [items, r] = await Promise.all([
    db.householdItem.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] }),
    db.reminder.findUnique({ where: { id: "household" } }),
  ]);
  return {
    items: items.map((i) => ({ name: i.name, group: asGroup(i.group) })),
    reminder: {
      repeat: r?.repeat === "weekly" ? "weekly" : "monthly",
      day: r?.day ?? 1,
      time: r?.time ?? "09:00",
      tz: r?.tz ?? "America/New_York",
      destinationId: r?.destinationId ?? null,
      destinationName: r?.destinationName ?? null,
      enabled: r?.enabled ?? false,
    },
  };
}

export async function saveHousehold(db: PrismaClient, items: HouseholdItem[], reminder: ReminderSettings) {
  await db.$transaction(async (tx) => {
    await tx.householdItem.deleteMany({});
    await tx.householdItem.createMany({ data: items.map((x, i) => ({ name: x.name, group: x.group, position: i })) });
    const data = {
      repeat: reminder.repeat,
      day: reminder.day,
      time: reminder.time,
      tz: reminder.tz,
      destinationId: reminder.destinationId,
      destinationName: reminder.destinationName,
      enabled: reminder.enabled,
    };
    await tx.reminder.upsert({ where: { id: "household" }, create: { id: "household", ...data }, update: data });
  });
}

export type CronOutcome =
  | { status: "not_due"; periodKey: string }
  | { status: "sent" | "preview"; periodKey: string; result: SlackResult }
  | { status: "failed"; periodKey: string; error: string };

/**
 * Called by the Railway cron (every ~15 min). Claims the period atomically so
 * overlapping cron runs can't double-send; releases the claim if Slack fails so
 * the next run retries.
 */
export async function runReminderCron(
  db: PrismaClient,
  now: Date,
  send: (channelId: string | null, text: string) => Promise<SlackResult>,
  shoppingUrl: string,
): Promise<CronOutcome> {
  const row = await db.reminder.findUnique({ where: { id: "household" } });
  if (!row) return { status: "not_due", periodKey: "" };
  const { due, periodKey } = reminderDue(
    { repeat: row.repeat === "weekly" ? "weekly" : "monthly", day: row.day, time: row.time, tz: row.tz, enabled: row.enabled },
    row.lastSentKey,
    now,
  );
  if (!due) return { status: "not_due", periodKey };
  const claim = await db.reminder.updateMany({
    where: { id: "household", OR: [{ lastSentKey: null }, { lastSentKey: { not: periodKey } }] },
    data: { lastSentKey: periodKey, lastSentAt: now },
  });
  if (claim.count !== 1) return { status: "not_due", periodKey };
  const { items } = await getHousehold(db);
  const result = await send(row.destinationId, reminderMessage(items, shoppingUrl));
  if (!result.ok) {
    await db.reminder.update({ where: { id: "household" }, data: { lastSentKey: row.lastSentKey, lastSentAt: row.lastSentAt } });
    return { status: "failed", periodKey, error: result.error };
  }
  return { status: result.sent ? "sent" : "preview", periodKey, result };
}

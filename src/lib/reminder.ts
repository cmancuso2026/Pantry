import { z } from "zod";
import { groupItems } from "./shopping";
import type { HouseholdItem } from "./recipe/schema";

export const ReminderSettingsSchema = z
  .object({
    repeat: z.enum(["weekly", "monthly"]),
    day: z.number().int(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    tz: z.string().min(1),
    destinationId: z.string().regex(/^[A-Z0-9]+$/).nullable(),
    destinationName: z.string().max(120).nullable(),
    enabled: z.boolean(),
  })
  .refine((r) => (r.repeat === "weekly" ? r.day >= 0 && r.day <= 6 : r.day >= 1 && r.day <= 28), {
    message: "day out of range for repeat",
    path: ["day"],
  });
export type ReminderSettings = z.infer<typeof ReminderSettingsSchema>;

export const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const ordinal = (n: number) => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]!);
};
export const fmtClock = (time: string) => {
  const [h = 0, m = 0] = time.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

export const OWNER_DM_LABEL = "Your Slack DM";

export function describeReminder(s: ReminderSettings, items: HouseholdItem[]): string {
  const when = s.repeat === "weekly" ? `every ${DOW[s.day]}` : `on the ${ordinal(s.day)} of every month`;
  const g = groupItems(items);
  const n = items.length;
  return `${n ? n + " items (" + g.map(([x]) => x).join(", ") + ")" : "No items"} → ${s.destinationName ?? OWNER_DM_LABEL}, ${when} around ${fmtClock(s.time)}.`;
}

/** The Slack text, same wording as the legacy scheduled reminder. */
export function reminderMessage(items: HouseholdItem[], shoppingUrl: string): string {
  return (
    "Restock reminder:\n" +
    groupItems(items)
      .map(([g, l]) => "- " + g + ": " + l.join(", ").toLowerCase())
      .join("\n") +
    "\nShopping list: " +
    shoppingUrl
  );
}

export interface LocalParts {
  date: string; // YYYY-MM-DD
  dow: number;
  dom: number;
  hhmm: string;
}

export function localParts(now: Date, tz: string): LocalParts {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday!);
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    dow,
    dom: Number(parts.day),
    hhmm: `${parts.hour}:${parts.minute}`,
  };
}

/**
 * A reminder is due on its day once local time reaches the set time, at most once
 * per local date (periodKey). The cron can run every few minutes; a late run on the
 * same day still sends.
 */
export function reminderDue(
  s: Pick<ReminderSettings, "repeat" | "day" | "time" | "tz" | "enabled">,
  lastSentKey: string | null,
  now: Date,
): { due: boolean; periodKey: string } {
  const p = localParts(now, s.tz);
  const dayMatches = s.repeat === "weekly" ? p.dow === s.day : p.dom === s.day;
  const due = s.enabled && dayMatches && p.hhmm >= s.time && lastSentKey !== p.date;
  return { due, periodKey: p.date };
}

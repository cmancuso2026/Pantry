import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { getHousehold } from "@/server/household";
import { json, requireOwnerMutation } from "@/server/http";
import { sendSlack } from "@/server/slack";
import { reminderMessage } from "@/lib/reminder";

/** "Send a test now": sends the saved reminder immediately (doesn't affect the schedule). */
export async function POST(req: Request) {
  const denied = await requireOwnerMutation(req);
  if (denied) return denied;
  const { items, reminder } = await getHousehold(prisma);
  const result = await sendSlack(reminder.destinationId, reminderMessage(items, `${env.appUrl}/shopping`));
  return json(result, result.ok ? 200 : 502);
}

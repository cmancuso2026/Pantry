import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { runReminderCron } from "@/server/household";
import { cronAuthorized, error, json } from "@/server/http";
import { sendSlack } from "@/server/slack";

export const dynamic = "force-dynamic";

/** Hit by the Railway cron service. Sends the household reminder when it's due. */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return error("Unauthorized", 401);
  if (env.demo) return json({ status: "disabled_in_demo" });
  const outcome = await runReminderCron(prisma, new Date(), sendSlack, `${env.appUrl}/shopping`);
  console.log(JSON.stringify({ evt: "cron.reminder", ...outcome, result: undefined }));
  return json(outcome, outcome.status === "failed" ? 502 : 200);
}

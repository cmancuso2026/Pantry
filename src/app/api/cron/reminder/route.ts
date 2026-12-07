import crypto from "node:crypto";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { runReminderCron } from "@/server/household";
import { error, json } from "@/server/http";
import { sendSlack } from "@/server/slack";

export const dynamic = "force-dynamic";

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get("authorization") ?? "";
  if (!secret) return false;
  const want = `Bearer ${secret}`;
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/** Hit by the Railway cron service. Sends the household reminder when it's due. */
export async function POST(req: Request) {
  if (!authorized(req)) return error("Unauthorized", 401);
  if (env.demo) return json({ status: "disabled_in_demo" });
  const outcome = await runReminderCron(prisma, new Date(), sendSlack, `${env.appUrl}/shopping`);
  console.log(JSON.stringify({ evt: "cron.reminder", ...outcome, result: undefined }));
  return json(outcome, outcome.status === "failed" ? 502 : 200);
}

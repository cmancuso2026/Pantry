import "server-only";
import { prisma } from "./db";
import { env } from "./env";
import { notifyOwnerOfSubmission } from "./review";
import { sendSlack } from "./slack";

/** Fire-and-forget Slack notice to Cole (preview only in demo mode). Never throws. */
export async function notifyOwner(id: string) {
  try {
    await notifyOwnerOfSubmission(prisma, id, env.appUrl, (c, t) => sendSlack(c, t));
  } catch (e) {
    console.error(JSON.stringify({ evt: "notify.failed", submissionId: id, message: (e as Error).message }));
  }
}

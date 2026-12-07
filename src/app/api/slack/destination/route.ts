import { z } from "zod";
import { prisma } from "@/server/db";
import { error, json, requireOwnerMutation, zodMessage } from "@/server/http";

const Body = z.object({ id: z.string().regex(/^[A-Z0-9]+$/).nullable(), name: z.string().min(1).max(120) });

/** Shared default destination for "Send to Slack" (legacy settings/slack). */
export async function PUT(req: Request) {
  const denied = await requireOwnerMutation(req);
  if (denied) return denied;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return error(zodMessage(parsed.error), 400);
  await prisma.setting.upsert({
    where: { key: "slackDest" },
    create: { key: "slackDest", value: parsed.data },
    update: { value: parsed.data },
  });
  return json({ ok: true });
}

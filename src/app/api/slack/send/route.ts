import { z } from "zod";
import { error, json, requireOwnerMutation, zodMessage } from "@/server/http";
import { sendSlack } from "@/server/slack";

const Body = z.object({
  text: z.string().min(1).max(8000),
  destinationId: z.string().regex(/^[A-Z0-9]+$/).nullable().optional(),
});

export async function POST(req: Request) {
  const denied = await requireOwnerMutation(req);
  if (denied) return denied;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return error(zodMessage(parsed.error), 400);
  const result = await sendSlack(parsed.data.destinationId ?? null, parsed.data.text);
  return json(result, result.ok ? 200 : 502);
}

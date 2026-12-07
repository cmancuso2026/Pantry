import { z } from "zod";
import { revalidateTag } from "next/cache";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { getHousehold, saveHousehold } from "@/server/household";
import { error, json, requireOwnerMutation, zodMessage } from "@/server/http";
import { HouseholdItemSchema } from "@/lib/recipe/schema";
import { ReminderSettingsSchema } from "@/lib/reminder";

export const dynamic = "force-dynamic";

const Body = z.object({
  items: z
    .array(HouseholdItemSchema)
    .max(200)
    .refine((a) => new Set(a.map((x) => x.name.toLowerCase())).size === a.length, "duplicate item"),
  reminder: ReminderSettingsSchema,
});

export async function GET() {
  return json(await getHousehold(prisma));
}

export async function PUT(req: Request) {
  const denied = await requireOwnerMutation(req);
  if (denied) return denied;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return error(zodMessage(parsed.error), 400);
  await saveHousehold(prisma, parsed.data.items, parsed.data.reminder);
  revalidateTag(DATA_TAG);
  return json(await getHousehold(prisma));
}

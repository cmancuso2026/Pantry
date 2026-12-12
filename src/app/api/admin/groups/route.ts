import { z } from "zod";
import { prisma } from "@/server/db";
import { createGroup, listGroups } from "@/server/shop-groups";
import { error, handle, isResponse, json, readJson, requireRole, zodMessage } from "@/server/http";

export const dynamic = "force-dynamic";

const Body = z.object({ name: z.string().trim().min(1).max(60) });

export async function GET(req: Request) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner"]);
    if (isResponse(v)) return v;
    return json({ groups: await listGroups(prisma) });
  });
}

/** Creates an empty shopping group. */
export async function POST(req: Request) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner"]);
    if (isResponse(v)) return v;
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return error(zodMessage(parsed.error), 400);
    return json({ group: await createGroup(prisma, parsed.data.name) }, 201);
  });
}

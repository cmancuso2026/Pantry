import { z } from "zod";
import { prisma } from "@/server/db";
import { forgetQuickItem, getCatalog } from "@/server/shopping-list";
import { error, handle, isResponse, json, readJson, requireRole, zodMessage } from "@/server/http";

export const dynamic = "force-dynamic";

const Body = z.object({ name: z.string().trim().min(1).max(120) });

/** Removes an item from the quick-add catalog (not from the current list). */
export async function DELETE(req: Request) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner", "Editor"]);
    if (isResponse(v)) return v;
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return error(zodMessage(parsed.error), 400);
    await forgetQuickItem(prisma, parsed.data.name);
    return json({ catalog: await getCatalog(prisma) });
  });
}

import { z } from "zod";
import { prisma } from "@/server/db";
import { changeList, getCatalog, getList } from "@/server/shopping-list";
import { listGroups } from "@/server/shop-groups";
import { error, handle, isResponse, json, readJson, requireRole, zodMessage } from "@/server/http";
import { ListOpSchema } from "@/lib/list";

export const dynamic = "force-dynamic";

const Body = z.object({ ops: z.array(ListOpSchema).min(1).max(50) });

/** The shared household list + quick-add catalog. Signed-in Owner and Editors only. */
export async function GET(req: Request) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner", "Editor"]);
    if (isResponse(v)) return v;
    const [list, catalog, groups] = await Promise.all([getList(prisma), getCatalog(prisma), listGroups(prisma)]);
    return json({ list, catalog, groups });
  });
}

export async function PATCH(req: Request) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner", "Editor"]);
    if (isResponse(v)) return v;
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return error(zodMessage(parsed.error), 400);
    const list = await changeList(prisma, parsed.data.ops);
    return json({ list, catalog: await getCatalog(prisma) });
  });
}

import { z } from "zod";
import { prisma } from "@/server/db";
import { getAppData } from "@/server/data";
import { getCatalog } from "@/server/shopping-list";
import { deleteGroup, updateGroup } from "@/server/shop-groups";
import { guessSection } from "@/lib/shopping";
import { error, handle, isResponse, json, readJson, requireRole, zodMessage } from "@/server/http";

export const dynamic = "force-dynamic";

const Body = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  // A missing section is guessed the same way as items added on the shopping page.
  items: z.array(z.object({ name: z.string().trim().min(1).max(120), section: z.string().min(1).max(60).optional() })).max(200).optional(),
});

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner"]);
    if (isResponse(v)) return v;
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return error(zodMessage(parsed.error), 400);
    const { id } = await ctx.params;
    let items: { name: string; section: string }[] | undefined;
    if (parsed.data.items) {
      const needGuess = parsed.data.items.some((i) => !i.section);
      const [catalog, data] = needGuess ? await Promise.all([getCatalog(prisma), getAppData()]) : [[], null];
      items = parsed.data.items.map((i) => ({ name: i.name, section: i.section ?? guessSection(i.name, catalog, data?.recipes ?? []) }));
    }
    const group = await updateGroup(prisma, id, { name: parsed.data.name, items });
    return group ? json({ group }) : error("Not found", 404);
  });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner"]);
    if (isResponse(v)) return v;
    await deleteGroup(prisma, (await ctx.params).id);
    return json({ ok: true });
  });
}

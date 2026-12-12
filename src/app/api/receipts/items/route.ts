import { z } from "zod";
import { prisma } from "@/server/db";
import { error, handle, isResponse, json, readJson, requireRole, zodMessage } from "@/server/http";
import { CATEGORIES } from "@/server/receipts/ai";
import { correctItems } from "@/server/receipts/import";

export const dynamic = "force-dynamic";

const Body = z.object({
  keys: z.array(z.string().min(1).max(300)).min(1).max(50),
  name: z.string().trim().min(1).max(80),
  category: z.enum(CATEGORIES),
  detail: z.string().trim().min(1).max(40),
});

/** Cole's correction of an item's plain name / category / detail. Remembered for future receipts. */
export async function PATCH(req: Request) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner"]);
    if (isResponse(v)) return v;
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return error(zodMessage(parsed.error), 400);
    const { keys, ...value } = parsed.data;
    const n = await correctItems(prisma, keys, value);
    if (!n) return error("Item not found", 404);
    return json({ updated: n });
  });
}

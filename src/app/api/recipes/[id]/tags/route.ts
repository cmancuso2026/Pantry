import { revalidateTag } from "next/cache";
import { z } from "zod";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { setRecipeTags } from "@/server/views";

export const dynamic = "force-dynamic";
const Body = z.object({ tagIds: z.array(z.string().min(1).max(60)).max(50) });

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    const tagIds = await setRecipeTags(prisma, v.user!, id, Body.parse(await readJson(req)).tagIds);
    revalidateTag(DATA_TAG);
    return json({ tagIds });
  });
}

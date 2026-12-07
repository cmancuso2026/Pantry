import { revalidateTag } from "next/cache";
import { z } from "zod";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { listViews, moveView } from "@/server/views";

export const dynamic = "force-dynamic";
const Body = z.object({ dir: z.union([z.literal(-1), z.literal(1)]) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    await moveView(prisma, v.user!, id, Body.parse(await readJson(req)).dir);
    revalidateTag(DATA_TAG);
    return json({ views: await listViews(prisma) });
  });
}

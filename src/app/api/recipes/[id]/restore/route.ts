import { revalidateTag } from "next/cache";
import { z } from "zod";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { restoreRevision } from "@/server/recipe-admin";

export const dynamic = "force-dynamic";
const Body = z.object({ revisionId: z.string().min(1).max(100) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    await restoreRevision(prisma, v.user!, id, Body.parse(await readJson(req)).revisionId);
    revalidateTag(DATA_TAG);
    return json({ ok: true });
  });
}

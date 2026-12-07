import { revalidateTag } from "next/cache";
import { z } from "zod";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { setRecipeStatus } from "@/server/recipe-admin";

export const dynamic = "force-dynamic";
const Body = z.object({ status: z.enum(["Draft", "Published", "Archived"]) });

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    await setRecipeStatus(prisma, v.user!, id, Body.parse(await readJson(req)).status);
    revalidateTag(DATA_TAG);
    return json({ ok: true });
  });
}

import { revalidateTag } from "next/cache";
import { z } from "zod";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { updateRecipe } from "@/server/recipe-admin";
import { DraftRecipeSchema } from "@/lib/recipe/draft";

export const dynamic = "force-dynamic";
const Body = z.object({ recipe: DraftRecipeSchema, reason: z.string().max(300).optional() });

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner", "Editor"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    const body = Body.parse(await readJson(req));
    const res = await updateRecipe(prisma, v.user!, id, body.recipe, body.reason);
    if (res.ok && res.changed) revalidateTag(DATA_TAG);
    return json(res, res.ok ? 200 : 422);
  });
}

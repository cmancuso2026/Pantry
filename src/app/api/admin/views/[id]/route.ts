import { revalidateTag } from "next/cache";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { deleteView, listViews, saveView } from "@/server/views";
import { ViewInputSchema } from "@/lib/views";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: Request, { params }: Ctx) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    await saveView(prisma, v.user!, id, ViewInputSchema.parse(await readJson(req)));
    revalidateTag(DATA_TAG);
    return json({ id, views: await listViews(prisma) });
  });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    await deleteView(prisma, v.user!, id);
    revalidateTag(DATA_TAG);
    return json({ views: await listViews(prisma) });
  });
}

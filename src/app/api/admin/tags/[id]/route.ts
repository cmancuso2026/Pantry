import { revalidateTag } from "next/cache";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { handle, isResponse, json, requireRole } from "@/server/http";
import { deleteTag, listTags } from "@/server/views";

export const dynamic = "force-dynamic";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    await deleteTag(prisma, v.user!, id);
    revalidateTag(DATA_TAG);
    return json({ tags: await listTags(prisma) });
  });
}

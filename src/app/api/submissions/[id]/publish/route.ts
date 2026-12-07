import { revalidateTag } from "next/cache";
import { after } from "next/server";
import { notifyOwner } from "@/server/notify";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { publishSubmission } from "@/server/submissions";
import { DraftSchema } from "@/lib/recipe/draft";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner", "Editor"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    const res = await publishSubmission(prisma, id, v.user!, DraftSchema.parse(await readJson(req)));
    if (res.status === "published") revalidateTag(DATA_TAG);
    if (res.status === "submitted_for_review") after(() => notifyOwner(id));
    return json(res, res.status === "invalid" ? 422 : 200);
  });
}

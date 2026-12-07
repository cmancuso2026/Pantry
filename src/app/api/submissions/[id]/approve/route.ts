import { revalidateTag } from "next/cache";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { env } from "@/server/env";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { sendMail } from "@/server/mail";
import { approveSubmission } from "@/server/review";
import { DraftSchema } from "@/lib/recipe/draft";

export const dynamic = "force-dynamic";

/** Approve (with changes when the draft was edited). Owner only. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    const res = await approveSubmission(prisma, id, v.user!, DraftSchema.parse(await readJson(req)), sendMail, env.appUrl);
    if (res.status === "published") revalidateTag(DATA_TAG);
    return json(res, res.status === "invalid" ? 422 : 200);
  });
}

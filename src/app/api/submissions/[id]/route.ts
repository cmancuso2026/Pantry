import { prisma } from "@/server/db";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { submissionView } from "@/server/submission-view";
import { loadSubmissionFor, saveDraft } from "@/server/submissions";
import { DraftSchema } from "@/lib/recipe/draft";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const v = await requireRole(req, ["Owner", "Editor"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => json(submissionView(await loadSubmissionFor(prisma, id, v.user!))));
}

/** Save draft. */
export async function PUT(req: Request, { params }: Ctx) {
  const v = await requireRole(req, ["Owner", "Editor"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    await saveDraft(prisma, id, v.user!, DraftSchema.parse(await readJson(req)));
    return json({ ok: true });
  });
}

import { prisma } from "@/server/db";
import { handle, isResponse, json, requireRole } from "@/server/http";
import { discardSubmission } from "@/server/submissions";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner", "Editor"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    await discardSubmission(prisma, id, v.user!);
    return json({ ok: true });
  });
}

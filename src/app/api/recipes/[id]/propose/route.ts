import { prisma } from "@/server/db";
import { handle, isResponse, json, requireRole } from "@/server/http";
import { getStorage } from "@/server/storage";
import { createEditSuggestion } from "@/server/suggestions";

export const dynamic = "force-dynamic";

/** Signed-in Editor (or Owner) starts an edit proposal for a recipe they can't edit directly. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner", "Editor"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => json(await createEditSuggestion(prisma, getStorage(), id, { user: v.user! }).then((r) => ({ id: r.id })), 201));
}

import { prisma } from "@/server/db";
import { error, handle, json, readJson, sameOrigin } from "@/server/http";
import { submissionView } from "@/server/submission-view";
import { suggesterKey } from "@/server/suggest-cookie";
import { loadForSuggester, saveSuggesterDraft } from "@/server/suggestions";
import { DraftSchema } from "@/lib/recipe/draft";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return handle(async () => {
    const v = submissionView(await loadForSuggester(prisma, id, await suggesterKey(id)));
    return json(v);
  });
}

export async function PUT(req: Request, { params }: Ctx) {
  if (!sameOrigin(req)) return error("Bad origin", 403);
  const { id } = await params;
  return handle(async () => {
    const key = await suggesterKey(id);
    await saveSuggesterDraft(prisma, id, key ?? "", DraftSchema.parse(await readJson(req)));
    return json({ ok: true });
  });
}

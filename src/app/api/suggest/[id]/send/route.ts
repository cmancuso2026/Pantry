import { after } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { error, handle, json, readJson, sameOrigin } from "@/server/http";
import { notifyOwner } from "@/server/notify";
import { suggesterKey } from "@/server/suggest-cookie";
import { sendSuggestion } from "@/server/suggestions";
import { DraftSchema } from "@/lib/recipe/draft";

export const dynamic = "force-dynamic";
const Body = z.object({ draft: DraftSchema, note: z.string().max(2000).nullable().optional() });

/** "Send to Cole". */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return error("Bad origin", 403);
  const { id } = await params;
  return handle(async () => {
    const body = Body.parse(await readJson(req));
    const res = await sendSuggestion(prisma, id, (await suggesterKey(id)) ?? "", body.draft, body.note ?? null);
    if (res.ok) after(() => notifyOwner(id));
    return json(res, res.ok ? 200 : 422);
  });
}

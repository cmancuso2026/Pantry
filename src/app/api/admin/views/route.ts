import { revalidateTag } from "next/cache";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { listViews, saveView } from "@/server/views";
import { ViewInputSchema } from "@/lib/views";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  return json(await listViews(prisma));
}

export async function POST(req: Request) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  return handle(async () => {
    const id = await saveView(prisma, v.user!, null, ViewInputSchema.parse(await readJson(req)));
    revalidateTag(DATA_TAG);
    return json({ id, views: await listViews(prisma) }, 201);
  });
}

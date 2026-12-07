import { revalidateTag } from "next/cache";
import { z } from "zod";
import { prisma } from "@/server/db";
import { DATA_TAG } from "@/server/data";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { createTag, listTags } from "@/server/views";

export const dynamic = "force-dynamic";
const Body = z.object({ label: z.string().trim().min(1).max(40) });

export async function GET(req: Request) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  return json(await listTags(prisma));
}

export async function POST(req: Request) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  return handle(async () => {
    const tag = await createTag(prisma, v.user!, Body.parse(await readJson(req)).label);
    revalidateTag(DATA_TAG);
    return json({ tag, tags: await listTags(prisma) }, 201);
  });
}

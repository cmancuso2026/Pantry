import { z } from "zod";
import { prisma } from "@/server/db";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { editorsPublishDirectly } from "@/server/submissions";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  return json({ editorsPublishDirectly: await editorsPublishDirectly(prisma) });
}

const Body = z.object({ editorsPublishDirectly: z.boolean() });
export async function PUT(req: Request) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  return handle(async () => {
    const { editorsPublishDirectly: value } = Body.parse(await readJson(req));
    await prisma.setting.upsert({ where: { key: "editorsPublishDirectly" }, create: { key: "editorsPublishDirectly", value }, update: { value } });
    return json({ editorsPublishDirectly: value });
  });
}

import { z } from "zod";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { sendMail } from "@/server/mail";
import { requestChanges } from "@/server/review";

export const dynamic = "force-dynamic";
const Body = z.object({ note: z.string().min(1).max(2000) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    await requestChanges(prisma, id, v.user!, Body.parse(await readJson(req)).note, sendMail, env.appUrl);
    return json({ ok: true });
  });
}

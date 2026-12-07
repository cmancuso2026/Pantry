import { z } from "zod";
import { prisma } from "@/server/db";
import { handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { sendMail } from "@/server/mail";
import { declineSubmission } from "@/server/review";

export const dynamic = "force-dynamic";
const Body = z.object({ note: z.string().max(2000).nullable().optional() });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    await declineSubmission(prisma, id, v.user!, Body.parse((await readJson(req)) ?? {}).note ?? null, sendMail);
    return json({ ok: true });
  });
}

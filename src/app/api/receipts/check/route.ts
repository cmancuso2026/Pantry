import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { error, handle, isResponse, json, requireRole } from "@/server/http";
import { checkNow } from "@/server/receipts/service";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** "Check now": reads new receipt emails right away. */
export async function POST(req: Request) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner"]);
    if (isResponse(v)) return v;
    if (env.demo) return error("The demo doesn't read email.", 403);
    if (!(await prisma.gmailConnection.findUnique({ where: { id: "owner" } }))) return error("Connect Gmail first.", 400);
    try {
      return json({ summary: await checkNow(prisma) });
    } catch (e) {
      return error((e as Error).message.slice(0, 200), 502);
    }
  });
}

import { prisma } from "@/server/db";
import { handle, isResponse, json, requireRole } from "@/server/http";
import { openToken } from "@/server/receipts/crypto";
import { revoke } from "@/server/receipts/gmail";
import { receiptsGoogleConfig } from "@/server/receipts/service";

export const dynamic = "force-dynamic";

/** Stops reading Gmail and gives the access back to Google. Saved receipts stay. */
export async function POST(req: Request) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner"]);
    if (isResponse(v)) return v;
    const conn = await prisma.gmailConnection.findUnique({ where: { id: "owner" } });
    if (conn) {
      const cfg = receiptsGoogleConfig();
      if (cfg) {
        try {
          await revoke(openToken(conn.refreshToken, cfg.clientSecret));
        } catch {
          // A token that can't be read can't be used either: just forget it.
        }
      }
      await prisma.gmailConnection.delete({ where: { id: "owner" } });
    }
    return json({ ok: true });
  });
}

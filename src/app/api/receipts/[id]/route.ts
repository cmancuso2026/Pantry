import { prisma } from "@/server/db";
import { error, handle, isResponse, json, requireRole } from "@/server/http";

export const dynamic = "force-dynamic";

/** Removes a receipt that shouldn't count (e.g. not a grocery order). Its email is never read again. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner"]);
    if (isResponse(v)) return v;
    const { id } = await params;
    const r = await prisma.receipt.findUnique({ where: { id }, select: { id: true } });
    if (!r) return error("Receipt not found", 404);
    await prisma.$transaction([
      prisma.receiptEmail.updateMany({ where: { receiptId: id }, data: { status: "NotReceipt", reason: "Removed by Cole", receiptId: null } }),
      prisma.receipt.delete({ where: { id } }),
    ]);
    return json({ ok: true });
  });
}

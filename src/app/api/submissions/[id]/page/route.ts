import { prisma } from "@/server/db";
import { handle, isResponse, requireRole } from "@/server/http";
import { getStorage } from "@/server/storage";
import { loadSubmissionFor, type RawInputs } from "@/server/submissions";

export const dynamic = "force-dynamic";

/** The saved copy of an imported web page, as plain text (never rendered as HTML on our origin). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner", "Editor"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    const sub = await loadSubmissionFor(prisma, id, v.user!);
    const key = (sub.rawInputs as unknown as RawInputs).fetched?.htmlKey;
    const data = key ? await getStorage().get(key) : null;
    if (!data) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `inline; filename="page-${id}.html.txt"`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
      },
    });
  });
}

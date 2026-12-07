import { after } from "next/server";
import { prisma } from "@/server/db";
import { getExtractor } from "@/server/extract";
import { error, handle, isResponse, json, requireRole } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { getStorage } from "@/server/storage";
import { loadSubmissionFor, runExtraction, type ExtractionState } from "@/server/submissions";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Re-run the AI (replaces the current draft). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requireRole(req, ["Owner", "Editor"]);
  if (isResponse(v)) return v;
  const { id } = await params;
  return handle(async () => {
    const sub = await loadSubmissionFor(prisma, id, v.user!);
    if (sub.status !== "Pending" && sub.status !== "ChangesRequested") return error("This submission is closed.", 409);
    const st = sub.extraction as unknown as ExtractionState | null;
    if (st && (st.status === "pending" || st.status === "running")) return error("Already reading this recipe.", 409);
    if (!rateLimit(`reextract:${id}`, 5, 60 * 60_000)) return error("Too many retries. Try again later.", 429);
    await prisma.submission.update({ where: { id }, data: { extraction: { status: "pending" } } });
    after(() => runExtraction(prisma, getStorage(), getExtractor(), id));
    return json({ ok: true }, 202);
  });
}

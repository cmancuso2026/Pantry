import { after, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { getExtractor } from "@/server/extract";
import { clientIp, error, handle, sameOrigin } from "@/server/http";
import { MAX_UPLOAD_BYTES } from "@/server/images";
import { rateLimit } from "@/server/rate-limit";
import { getStorage } from "@/server/storage";
import { setSuggesterKey } from "@/server/suggest-cookie";
import { createEditSuggestion, createSuggestion } from "@/server/suggestions";
import { MAX_PHOTOS, runExtraction } from "@/server/submissions";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v : null);

/** Public: start a suggestion (new recipe, or an edit when `recipeId` is set). No account needed. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return error("Bad origin", 403);
  const ip = clientIp(req);
  if (!rateLimit(`suggest-burst:${ip}`, 10, 10 * 60_000)) return error("Too many requests. Try again in a few minutes.", 429);
  return handle(async () => {
    const form = await req.formData().catch(() => null);
    if (!form) return error("Expected a form upload.", 400);
    const files = form.getAll("photos").filter((f): f is File => typeof f !== "string" && f.size > 0);
    if (files.length > MAX_PHOTOS) return error(`Up to ${MAX_PHOTOS} photos.`, 400);
    if (files.some((f) => f.size > MAX_UPLOAD_BYTES)) return error("Each photo must be 10 MB or smaller.", 413);
    const email = str(form.get("email"))?.trim() || null;
    if (email && (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return error("That email doesn't look right.", 400);
    const input = {
      name: str(form.get("name")) ?? "",
      email,
      honeypot: str(form.get("website")),
      ip,
      photos: await Promise.all(files.map(async (f) => Buffer.from(await f.arrayBuffer()))),
      text: str(form.get("text")),
      url: str(form.get("url")),
    };
    const recipeId = str(form.get("recipeId"));
    const storage = getStorage();
    const { id, key } = recipeId ? await createEditSuggestion(prisma, storage, recipeId, input) : await createSuggestion(prisma, storage, input);
    if (!recipeId) after(() => runExtraction(prisma, storage, getExtractor(), id));
    const res = NextResponse.json({ id }, { status: 201 });
    setSuggesterKey(res, id, key!);
    return res;
  });
}

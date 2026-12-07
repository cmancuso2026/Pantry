import { after } from "next/server";
import { prisma } from "@/server/db";
import { getExtractor } from "@/server/extract";
import { error, handle, isResponse, json, requireRole } from "@/server/http";
import { MAX_UPLOAD_BYTES } from "@/server/images";
import { rateLimit } from "@/server/rate-limit";
import { getStorage } from "@/server/storage";
import { createSubmission, MAX_PHOTOS, runExtraction } from "@/server/submissions";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Multipart: photos (0–10 files), text, url. Extraction runs after the response. */
export async function POST(req: Request) {
  const v = await requireRole(req, ["Owner", "Editor"]);
  if (isResponse(v)) return v;
  return handle(async () => {
    if (!rateLimit(`submit:${v.user!.id}`, 30, 60 * 60_000)) return error("Too many submissions this hour. Try again later.", 429);
    const form = await req.formData().catch(() => null);
    if (!form) return error("Expected a form upload.", 400);
    const files = form.getAll("photos").filter((f): f is File => typeof f !== "string" && f.size > 0);
    if (files.length > MAX_PHOTOS) return error(`Up to ${MAX_PHOTOS} photos per recipe.`, 400);
    if (files.some((f) => f.size > MAX_UPLOAD_BYTES)) return error("Each photo must be 10 MB or smaller.", 413);
    const text = form.get("text");
    const url = form.get("url");
    const id = await createSubmission(prisma, getStorage(), v.user!, {
      photos: await Promise.all(files.map(async (f) => Buffer.from(await f.arrayBuffer()))),
      text: typeof text === "string" ? text : null,
      url: typeof url === "string" ? url : null,
    });
    after(() => runExtraction(prisma, getStorage(), getExtractor(), id));
    return json({ id }, 201);
  });
}

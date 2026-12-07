import { prisma } from "@/server/db";
import { canViewMedia } from "@/server/media-access";
import { getViewer } from "@/server/owner";
import { getStorage } from "@/server/storage";

export const dynamic = "force-dynamic";

/** Serves a stored original after an access check. Never redirects to the bucket. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const notFound = () => new Response("Not found", { status: 404 });
  if (!/^[a-z0-9]{10,40}$/i.test(id)) return notFound();
  const m = await prisma.media.findUnique({ where: { id } });
  if (!m) return notFound();
  const access = await canViewMedia(prisma, m, await getViewer());
  if (!access.ok) return notFound(); // don't reveal existence
  const data = await getStorage().get(m.storageKey);
  if (!data) return notFound();
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": m.contentType === "image/png" ? "image/png" : "image/jpeg",
      "Content-Length": String(data.length),
      "Cache-Control": access.isPublic ? "public, max-age=3600" : "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

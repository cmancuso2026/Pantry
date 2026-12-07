import { demoSandboxes } from "@/server/demo";
import { currentSandboxId } from "@/server/demo/sandbox";
import { env } from "@/server/env";
import { error, json, sameOrigin } from "@/server/http";

export const dynamic = "force-dynamic";

/** "Reset my demo": drops this visitor's copy; the next page load starts fresh from the template. */
export async function POST(req: Request) {
  if (!env.demo) return error("Not found", 404);
  if (!sameOrigin(req)) return error("Bad origin", 403);
  const id = await currentSandboxId();
  if (!id) return error("No demo session", 400);
  await demoSandboxes().reset(id);
  return json({ ok: true });
}

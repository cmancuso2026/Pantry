import { demoSandboxes } from "@/server/demo";
import { env } from "@/server/env";
import { cronAuthorized, error, json } from "@/server/http";

export const dynamic = "force-dynamic";

/** Nightly (demo service only): drop every visitor sandbox; each starts again from the template. */
export async function POST(req: Request) {
  if (!cronAuthorized(req)) return error("Unauthorized", 401);
  if (!env.demo) return json({ status: "not_demo" });
  const dropped = await demoSandboxes().resetAll();
  console.log(JSON.stringify({ evt: "cron.demo_reset", dropped }));
  return json({ status: "reset", dropped });
}

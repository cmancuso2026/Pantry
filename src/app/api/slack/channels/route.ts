import { error, json } from "@/server/http";
import { isOwner } from "@/server/owner";
import { searchChannels } from "@/server/slack";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await isOwner())) return error("Owner sign-in required", 401);
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const words = q.trim().replace(/^#/, "").split(/\s+/).filter(Boolean).slice(0, 5);
  if (!words.length) return json({ channels: [] });
  try {
    return json({ channels: await searchChannels(words) });
  } catch (e) {
    return error(`Slack didn't answer: ${(e as Error).message}`, 502);
  }
}

import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { json } from "@/server/http";
import { getViewer } from "@/server/owner";
import { slackConfigured } from "@/server/slack";
import { OWNER_DM_LABEL } from "@/lib/slack-labels";
import type { Me } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const viewer = await getViewer();
  const owner = viewer.role === "Owner";
  let slackDest: Me["slackDest"] = { id: null, name: OWNER_DM_LABEL };
  if (owner) {
    const s = await prisma.setting.findUnique({ where: { key: "slackDest" } });
    const v = s?.value as { id?: string; name?: string } | undefined;
    if (v?.id) slackDest = { id: v.id, name: v.name ?? v.id };
  }
  const me: Me = {
    owner,
    role: viewer.role,
    user: viewer.user ? { name: viewer.user.name, email: viewer.user.email } : null, slackConfigured: env.demo || slackConfigured(), demo: env.demo, slackDest };
  return json(me);
}

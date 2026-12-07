import { z } from "zod";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { error, handle, isResponse, json, readJson, requireRole } from "@/server/http";
import { sendMail } from "@/server/mail";
import { rateLimit } from "@/server/rate-limit";
import { inviteEditor, listUsers, setUserDisabled } from "@/server/users";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  return json(await listUsers(prisma));
}

const Invite = z.object({ email: z.string().trim().email().max(200), name: z.string().trim().max(80).nullable().optional() });
export async function POST(req: Request) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  if (env.demo) return error("Managing editors is turned off in the demo.", 403);
  return handle(async () => {
    if (!rateLimit(`invite:${v.user!.id}`, 20, 60 * 60_000)) return error("Too many invites this hour.", 429);
    const body = Invite.parse(await readJson(req));
    const res = await inviteEditor(prisma, v.user!, { email: body.email, name: body.name ?? null }, sendMail, env.appUrl);
    return json({ ...res, users: await listUsers(prisma) }, 201);
  });
}

const Patch = z.object({ id: z.string().min(1).max(100), disabled: z.boolean() });
export async function PATCH(req: Request) {
  const v = await requireRole(req, ["Owner"]);
  if (isResponse(v)) return v;
  if (env.demo) return error("Managing editors is turned off in the demo.", 403);
  return handle(async () => {
    const body = Patch.parse(await readJson(req));
    await setUserDisabled(prisma, v.user!, body.id, body.disabled);
    return json({ users: await listUsers(prisma) });
  });
}

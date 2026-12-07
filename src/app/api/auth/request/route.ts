import { z } from "zod";
import { prisma } from "@/server/db";
import { requestLogin } from "@/server/auth";
import { env } from "@/server/env";
import { clientIp, error, json, sameOrigin } from "@/server/http";
import { sendMail } from "@/server/mail";
import { rateLimit } from "@/server/rate-limit";

const Body = z.object({ email: z.string().trim().email().max(200) });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return error("Bad origin", 403);
  if (!rateLimit(`signin:${clientIp(req)}`, 10, 15 * 60_000)) return error("Too many requests. Try again later.", 429);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return error("Enter a valid email address.", 400);
  try {
    await requestLogin(prisma, parsed.data.email, sendMail, env.appUrl);
  } catch (e) {
    console.error(JSON.stringify({ evt: "auth.request_failed", message: (e as Error).message }));
    return error("Couldn't send the email. Try again in a minute.", 502);
  }
  // Same answer whether or not the email has access.
  return json({ ok: true });
}

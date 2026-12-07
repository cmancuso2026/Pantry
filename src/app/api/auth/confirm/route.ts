import { z } from "zod";
import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { confirmLogin, SESSION_COOKIE, sessionCookieOptions } from "@/server/auth";
import { clientIp, error, sameOrigin } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";

const Body = z.object({ token: z.string().min(20).max(200) });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return error("Bad origin", 403);
  if (!rateLimit(`confirm:${clientIp(req)}`, 20, 15 * 60_000)) return error("Too many attempts. Try again later.", 429);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return error("That link isn't valid.", 400);
  const result = await confirmLogin(prisma, parsed.data.token);
  if (!result) return error("That link has expired or was already used. Request a new one.", 400);
  const res = NextResponse.json({ ok: true, role: result.user.role });
  res.cookies.set(SESSION_COOKIE, result.sessionToken, sessionCookieOptions());
  return res;
}

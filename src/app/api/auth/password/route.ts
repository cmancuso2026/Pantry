import { z } from "zod";
import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { passwordLogin, SESSION_COOKIE, sessionCookieOptions } from "@/server/auth";
import { clientIp, error, sameOrigin } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";

const Body = z.object({ username: z.string().max(200), password: z.string().max(500) });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return error("Bad origin", 403);
  if (!rateLimit(`password:${clientIp(req)}`, 10, 15 * 60_000)) return error("Too many attempts. Wait 15 minutes and try again.", 429);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return error("Enter your username and password.", 400);
  const result = await passwordLogin(prisma, parsed.data.username, parsed.data.password);
  if (!result.ok) {
    if (result.reason === "not_configured") {
      console.warn(JSON.stringify({ evt: "auth.password_not_configured" }));
      return error("Sign-in isn't set up yet (OWNER_USERNAME and OWNER_PASSWORD).", 503);
    }
    return error("That username and password don't match.", 401);
  }
  const res = NextResponse.json({ ok: true, role: result.user.role });
  res.cookies.set(SESSION_COOKIE, result.sessionToken, sessionCookieOptions());
  return res;
}

import { z } from "zod";
import { NextResponse } from "next/server";
import { error, sameOrigin } from "@/server/http";
import { checkOwnerKey, OWNER_COOKIE } from "@/server/owner";
import { rateLimit } from "@/server/rate-limit";

const Body = z.object({ key: z.string().min(1).max(200) });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return error("Bad origin", 403);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`unlock:${ip}`, 10, 15 * 60_000)) return error("Too many attempts. Try again later.", 429);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return error("Enter the key", 400);
  const token = checkOwnerKey(parsed.data.key);
  if (!token) return error("That key didn't match.", 401);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(OWNER_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  });
  return res;
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return error("Bad origin", 403);
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(OWNER_COOKIE);
  return res;
}

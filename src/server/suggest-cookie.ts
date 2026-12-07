import "server-only";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { env } from "./env";

/** Each suggestion's private key lives in its own httpOnly cookie on the suggester's browser. */
export const suggestCookie = (id: string) => `pantry_sk_${id}`;
export async function suggesterKey(id: string) {
  return (await cookies()).get(suggestCookie(id))?.value ?? null;
}
export function setSuggesterKey(res: NextResponse, id: string, key: string) {
  res.cookies.set(suggestCookie(id), key, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && !env.appUrl.startsWith("http://"),
    path: "/",
    maxAge: 90 * 24 * 3600,
  });
}

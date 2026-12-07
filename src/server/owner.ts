/**
 * Phase 1 interim owner gate (replaced by magic-link auth + roles in Phase 2).
 * Entering OWNER_KEY at /unlock sets an httpOnly cookie holding an HMAC
 * (keyed by AUTH_SECRET) so the key itself is never stored client-side.
 */
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { env } from "./env";

export const OWNER_COOKIE = "pantry_owner";

function token(): string | null {
  const secret = process.env.AUTH_SECRET;
  const key = process.env.OWNER_KEY;
  if (!secret || !key) return null;
  return crypto.createHmac("sha256", secret).update("owner:" + key).digest("base64url");
}

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function checkOwnerKey(candidate: string): string | null {
  const key = process.env.OWNER_KEY;
  const t = token();
  if (!key || !t) return null;
  return safeEqual(candidate, key) ? t : null;
}

export async function isOwner(): Promise<boolean> {
  if (env.demo) return true; // SPEC §10: every demo visitor is the Owner (sandboxed in Phase 3)
  const t = token();
  if (!t) return false;
  const c = (await cookies()).get(OWNER_COOKIE)?.value;
  return !!c && safeEqual(c, t);
}

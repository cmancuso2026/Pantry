import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { authUrl } from "@/server/receipts/gmail";
import { receiptsGoogleConfig } from "@/server/receipts/service";
import { error, handle, isResponse, requireRole } from "@/server/http";
import { env } from "@/server/env";

export const dynamic = "force-dynamic";
const STATE_COOKIE = "pantry_gmail_state";

/** Owner only: starts Google sign-in for read-only Gmail access. */
export async function GET(req: Request) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner"]);
    if (isResponse(v)) return v;
    if (env.demo) return error("Gmail isn't connected in the demo.", 403);
    const cfg = receiptsGoogleConfig();
    if (!cfg) return error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first.", 400);
    const state = crypto.randomBytes(24).toString("base64url");
    const res = NextResponse.redirect(authUrl(cfg, state));
    res.cookies.set(STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: env.appUrl.startsWith("https:"), path: "/api/gmail", maxAge: 600 });
    return res;
  });
}

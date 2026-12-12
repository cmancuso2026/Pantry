import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { handle, isResponse, requireRole } from "@/server/http";
import { sealToken } from "@/server/receipts/crypto";
import { exchangeCode, gmailApi } from "@/server/receipts/gmail";
import { checkNow, receiptsGoogleConfig } from "@/server/receipts/service";

export const dynamic = "force-dynamic";
const STATE_COOKIE = "pantry_gmail_state";

const back = (q: Record<string, string>) => NextResponse.redirect(`${env.appUrl}/admin/spending?tab=receipts&${new URLSearchParams(q)}`);

/** Google sends Cole back here after he approves read-only Gmail access. */
export async function GET(req: Request) {
  return handle(async () => {
    const v = await requireRole(req, ["Owner"]);
    if (isResponse(v)) return v;
    const cfg = receiptsGoogleConfig();
    const url = new URL(req.url);
    const jar = await cookies();
    const want = jar.get(STATE_COOKIE)?.value ?? "";
    const got = url.searchParams.get("state") ?? "";
    jar.delete({ name: STATE_COOKIE, path: "/api/gmail" });
    if (!cfg || env.demo) return back({ gmail: "error", msg: "Gmail isn't set up on this server." });
    if (url.searchParams.get("error")) return back({ gmail: "error", msg: "Google sign-in was cancelled." });
    if (!want || want.length !== got.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got)))
      return back({ gmail: "error", msg: "That sign-in link expired. Try Connect Gmail again." });
    const code = url.searchParams.get("code");
    if (!code) return back({ gmail: "error", msg: "Google didn't send a sign-in code." });
    try {
      const t = await exchangeCode(cfg, code);
      const email = await gmailApi(t.accessToken).profileEmail();
      const data = { email, refreshToken: sealToken(t.refreshToken, cfg.clientSecret), scope: t.scope, connectedAt: new Date(), lastError: null };
      await prisma.gmailConnection.upsert({ where: { id: "owner" }, create: { id: "owner", ...data }, update: data });
    } catch (e) {
      console.error(JSON.stringify({ evt: "gmail.connect_failed", error: (e as Error).message }));
      return back({ gmail: "error", msg: (e as Error).message.slice(0, 200) });
    }
    // First read of past receipts starts now, in the background.
    void checkNow(prisma).catch((e) => console.error(JSON.stringify({ evt: "receipts.check_failed", error: (e as Error).message })));
    return back({ gmail: "connected" });
  });
}

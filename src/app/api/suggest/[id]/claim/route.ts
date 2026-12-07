import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { setSuggesterKey } from "@/server/suggest-cookie";
import { loadForSuggester } from "@/server/suggestions";

export const dynamic = "force-dynamic";

/** The emailed "make changes" link: stores the key in this browser, then opens the suggestion. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const key = new URL(req.url).searchParams.get("key");
  try {
    await loadForSuggester(prisma, id, key);
  } catch {
    return NextResponse.redirect(`${env.appUrl}/suggest?expired=1`, 303);
  }
  const res = NextResponse.redirect(`${env.appUrl}/suggest/${id}`, 303);
  setSuggesterKey(res, id, key!);
  return res;
}

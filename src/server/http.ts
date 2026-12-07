import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import { isOwner } from "./owner";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/** CSRF defence for cookie-authenticated mutations: the Origin must match the Host. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Returns an error response unless the request is a same-origin request from the owner. */
export async function requireOwnerMutation(req: Request): Promise<NextResponse | null> {
  if (!sameOrigin(req)) return error("Bad origin", 403);
  if (!(await isOwner())) return error("Owner sign-in required", 401);
  return null;
}

export const zodMessage = (e: ZodError) => e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");

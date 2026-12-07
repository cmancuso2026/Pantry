import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import { getViewer, type Viewer, type ViewerRole } from "./owner";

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

export const clientIp = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";

/**
 * Same-origin + role check for mutations. Returns the viewer, or an error response.
 */
export async function requireRole(req: Request | null, roles: ViewerRole[]): Promise<Viewer | NextResponse> {
  if (req && req.method !== "GET" && !sameOrigin(req)) return error("Bad origin", 403);
  const viewer = await getViewer();
  if (!roles.includes(viewer.role)) return error(viewer.user ? "Not allowed" : "Sign-in required", viewer.user ? 403 : 401);
  return viewer;
}
export const isResponse = (x: unknown): x is NextResponse => x instanceof NextResponse;

/** Back-compat for Phase 1 routes. */
export async function requireOwnerMutation(req: Request): Promise<NextResponse | null> {
  const v = await requireRole(req, ["Owner"]);
  return isResponse(v) ? v : null;
}

export const zodMessage = (e: ZodError) => e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");

/**
 * Wraps a route body: maps known service errors to clean JSON responses and
 * logs anything unexpected without leaking details to the client.
 */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    const { SubmissionError } = await import("./submissions");
    const { ImageError } = await import("./images");
    const { ZodError } = await import("zod");
    if (e instanceof SubmissionError) return error(e.message, e.status);
    if (e instanceof ImageError) return error(e.message, 400);
    if (e instanceof ZodError) return error(zodMessage(e), 400);
    console.error(JSON.stringify({ evt: "route_error", message: (e as Error).message }));
    return error("Something went wrong.", 500);
  }
}

export async function readJson(req: Request): Promise<unknown> {
  return req.json().catch(() => null);
}

/** Cron endpoints: `Authorization: Bearer $CRON_SECRET`. */
export function cronAuthorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  const got = req.headers.get("authorization") ?? "";
  if (!secret) return false;
  const want = `Bearer ${secret}`;
  return got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

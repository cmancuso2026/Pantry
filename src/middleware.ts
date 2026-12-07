import { NextResponse, type NextRequest } from "next/server";

const DEMO_COOKIE = "pantry_demo"; // keep in sync with src/server/demo/sandbox.ts

/** Demo only: give each visitor a sandbox id on their first request (SPEC §10). */
export function middleware(req: NextRequest) {
  if (process.env.DEMO_MODE !== "true") return NextResponse.next();
  const existing = req.cookies.get(DEMO_COOKIE)?.value;
  if (existing && /^[a-f0-9]{20}$/.test(existing)) return NextResponse.next();
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  // Make the cookie visible to this same request, then to the browser.
  req.cookies.set(DEMO_COOKIE, id);
  const res = NextResponse.next({ request: { headers: req.headers } });
  res.cookies.set(DEMO_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: req.nextUrl.protocol === "https:", path: "/", maxAge: 60 * 60 * 24 * 7 });
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|robots.txt).*)"],
};

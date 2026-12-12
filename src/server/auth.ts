/**
 * Magic-link auth (SPEC D3). No "server-only" import so tests can drive it; the
 * PrismaClient and mailer are passed in.
 *
 * - Only known, enabled users (or OWNER_EMAIL, bootstrapped as Owner) get a link.
 *   Responses never reveal whether an email has access.
 * - Tokens: 32 random bytes; only SHA-256 is stored; single use; 15 minutes.
 * - The emailed link opens a confirm page that POSTs the token, so link scanners
 *   that prefetch URLs can't burn it.
 * - Owner password sign-in: OWNER_USERNAME + OWNER_PASSWORD (server env only),
 *   compared in constant time. No email needed.
 * - Sessions: last SESSION_HOURS (30 days, Cole's choice), also across browser
 *   restarts; not extended by use. Signing out ends them. Cookie holds the raw
 *   token, DB holds its hash.
 */
import crypto from "node:crypto";
import type { PrismaClient, Role } from "@prisma/client";
import type { Mailer } from "./mail";

export const SESSION_COOKIE = "pantry_session";
export const SESSION_HOURS = 30 * 24;
const TOKEN_MINUTES = 15;

export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const randomToken = () => crypto.randomBytes(32).toString("base64url");
export const normalizeEmail = (e: string) => e.trim().toLowerCase();

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
  role: Role;
}

/** Returns the user who may sign in with this email, creating the Owner on first use. */
async function eligibleUser(db: PrismaClient, email: string) {
  const owner = process.env.OWNER_EMAIL ? normalizeEmail(process.env.OWNER_EMAIL) : null;
  let user = await db.user.findUnique({ where: { email } });
  if (!user && owner && email === owner) {
    user = await db.user.create({ data: { email, role: "Owner", name: null } });
  }
  if (user && owner && email === owner && user.role !== "Owner") {
    user = await db.user.update({ where: { id: user.id }, data: { role: "Owner", disabled: false } });
  }
  if (!user || user.disabled) return null;
  return user;
}

export async function requestLogin(
  db: PrismaClient,
  rawEmail: string,
  mailer: Mailer,
  appUrl: string,
  purpose: "signin" | "invite" = "signin",
): Promise<{ sent: boolean }> {
  const email = normalizeEmail(rawEmail);
  const user = await eligibleUser(db, email);
  // The visitor always sees the same answer; the reason goes to the server log only (no email address).
  if (!user) {
    console.warn(JSON.stringify({ evt: "auth.link_skipped", reason: process.env.OWNER_EMAIL ? "not_a_user" : "owner_email_not_set" }));
    return { sent: false };
  }
  // At most 5 links per email per 15 minutes.
  const recent = await db.loginToken.count({ where: { email, createdAt: { gt: new Date(Date.now() - TOKEN_MINUTES * 60_000) } } });
  if (recent >= 5) {
    console.warn(JSON.stringify({ evt: "auth.link_skipped", reason: "too_many_links_try_in_15_min" }));
    return { sent: false };
  }
  const token = randomToken();
  await db.loginToken.create({ data: { id: sha256(token), email, expiresAt: new Date(Date.now() + TOKEN_MINUTES * 60_000) } });
  const link = `${appUrl}/signin/confirm?token=${encodeURIComponent(token)}`;
  await mailer({
    to: email,
    subject: purpose === "invite" ? "You're invited to Pantry" : "Your Pantry sign-in link",
    text:
      (purpose === "invite" ? "You've been invited to add recipes to Pantry.\n\n" : "") +
      `Sign in to Pantry:\n${link}\n\nThis link works once and expires in ${TOKEN_MINUTES} minutes. If you didn't ask for it, ignore this email.`,
  });
  return { sent: true };
}

/** Consumes a login token and creates a session. Returns the raw session token. */
export async function confirmLogin(db: PrismaClient, token: string): Promise<{ sessionToken: string; user: SessionUser } | null> {
  const id = sha256(token);
  const now = new Date();
  // Atomically claim the token (single use).
  const claimed = await db.loginToken.updateMany({ where: { id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
  if (claimed.count !== 1) return null;
  const lt = await db.loginToken.findUnique({ where: { id } });
  if (!lt) return null;
  const user = await eligibleUser(db, lt.email);
  if (!user) return null;
  return startSession(db, user, now);
}

async function startSession(db: PrismaClient, user: { id: string; email: string; name: string | null; role: Role }, now = new Date()) {
  const sessionToken = randomToken();
  await db.session.create({
    data: { id: sha256(sessionToken), userId: user.id, expiresAt: new Date(now.getTime() + SESSION_HOURS * 3_600_000) },
  });
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: now } });
  return { sessionToken, user: { id: user.id, email: user.email, name: user.name, role: user.role } as SessionUser };
}

/** Placeholder address for the Owner account when OWNER_EMAIL isn't set. */
export const OWNER_FALLBACK_EMAIL = "owner@pantry.invalid";

const digestEqual = (a: string, b: string) => crypto.timingSafeEqual(crypto.createHash("sha256").update(a).digest(), crypto.createHash("sha256").update(b).digest());

/**
 * Owner sign-in with the username and password from the server's environment.
 * Username ignores case and surrounding spaces; the password must match exactly.
 */
export async function passwordLogin(
  db: PrismaClient,
  username: string,
  password: string,
): Promise<{ ok: true; sessionToken: string; user: SessionUser } | { ok: false; reason: "not_configured" | "wrong" }> {
  const wantUser = process.env.OWNER_USERNAME?.trim();
  const wantPass = process.env.OWNER_PASSWORD;
  if (!wantUser || !wantPass) return { ok: false, reason: "not_configured" };
  // Compare both, always, so timing doesn't reveal which one was wrong.
  const userOk = digestEqual(username.trim().toLowerCase(), wantUser.toLowerCase());
  const passOk = digestEqual(password, wantPass);
  if (!userOk || !passOk) return { ok: false, reason: "wrong" };
  const email = normalizeEmail(process.env.OWNER_EMAIL || OWNER_FALLBACK_EMAIL);
  const user = await db.user.upsert({ where: { email }, create: { email, role: "Owner", name: null }, update: { role: "Owner", disabled: false } });
  return { ok: true, ...(await startSession(db, user)) };
}

export async function userForSession(db: PrismaClient, token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  const s = await db.session.findUnique({ where: { id: sha256(token) }, include: { user: true } });
  if (!s || s.expiresAt <= new Date() || s.user.disabled) return null;
  return { id: s.user.id, email: s.user.email, name: s.user.name, role: s.user.role };
}

export async function endSession(db: PrismaClient, token: string | undefined | null) {
  if (token) await db.session.deleteMany({ where: { id: sha256(token) } });
}

/** Cookie settings for a session: no max-age, so it ends when the browser closes. */
export const sessionCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" && !process.env.APP_URL?.trim().startsWith("http://"),
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_HOURS * 3600,
});

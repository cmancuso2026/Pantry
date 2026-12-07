import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { confirmLogin, endSession, OWNER_FALLBACK_EMAIL, passwordLogin, requestLogin, SESSION_HOURS, sha256, userForSession } from "../src/server/auth";
import type { Mail } from "../src/server/mail";
import { testDb, wipe } from "./helpers";

const db = testDb();
afterAll(() => db.$disconnect());
const outbox: Mail[] = [];
const mailer = async (m: Mail) => void outbox.push(m);
const tokenFrom = (m: Mail) => decodeURIComponent(m.text.match(/token=([^\s]+)/)![1]!);

beforeEach(async () => {
  await wipe(db);
  outbox.length = 0;
  process.env.OWNER_EMAIL = "Owner@Example.com";
  process.env.OWNER_USERNAME = "Cole";
  process.env.OWNER_PASSWORD = "correct horse battery";
});

describe("magic-link auth", () => {
  it("bootstraps the owner from OWNER_EMAIL and signs in with a single-use link", async () => {
    expect(await requestLogin(db, " owner@example.COM ", mailer, "https://pantry.test")).toEqual({ sent: true });
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.text).toContain("https://pantry.test/signin/confirm?token=");
    const token = tokenFrom(outbox[0]!);
    // Only the hash is stored.
    expect(await db.loginToken.findUnique({ where: { id: token } })).toBeNull();
    expect(await db.loginToken.findUnique({ where: { id: sha256(token) } })).not.toBeNull();

    const res = await confirmLogin(db, token);
    expect(res?.user).toMatchObject({ email: "owner@example.com", role: "Owner" });
    expect(await confirmLogin(db, token)).toBeNull(); // single use
    expect(await userForSession(db, res!.sessionToken)).toMatchObject({ role: "Owner" });
    await endSession(db, res!.sessionToken);
    expect(await userForSession(db, res!.sessionToken)).toBeNull();
  });

  it("sends nothing to unknown emails (and says the same thing)", async () => {
    expect(await requestLogin(db, "stranger@example.com", mailer, "u")).toEqual({ sent: false });
    expect(outbox).toHaveLength(0);
    expect(await db.user.count()).toBe(0);
  });

  it("lets invited editors in, and locks out disabled ones", async () => {
    const ed = await db.user.create({ data: { email: "ed@example.com", role: "Editor" } });
    await requestLogin(db, "ed@example.com", mailer, "u");
    const res = await confirmLogin(db, tokenFrom(outbox[0]!));
    expect(res?.user.role).toBe("Editor");
    await db.user.update({ where: { id: ed.id }, data: { disabled: true } });
    expect(await userForSession(db, res!.sessionToken)).toBeNull();
    expect(await requestLogin(db, "ed@example.com", mailer, "u")).toEqual({ sent: false });
  });

  it("rejects expired tokens and rate-limits link requests", async () => {
    await requestLogin(db, "owner@example.com", mailer, "u");
    await db.loginToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await confirmLogin(db, tokenFrom(outbox[0]!))).toBeNull();
    for (let i = 0; i < 6; i++) await requestLogin(db, "owner@example.com", mailer, "u");
    expect(outbox.length).toBe(5);
  });
});

describe("owner password sign-in", () => {
  it("signs the owner in with the configured username and password", async () => {
    const res = await passwordLogin(db, "  cole ", "correct horse battery");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.user).toMatchObject({ email: "owner@example.com", role: "Owner" });
    expect(await userForSession(db, res.sessionToken)).toMatchObject({ role: "Owner" });
    // Signing in again reuses the same Owner account.
    await passwordLogin(db, "Cole", "correct horse battery");
    expect(await db.user.count()).toBe(1);
  });

  it("rejects a wrong username or password and creates nothing", async () => {
    expect(await passwordLogin(db, "Cole", "correct horse")).toEqual({ ok: false, reason: "wrong" });
    expect(await passwordLogin(db, "Coleman", "correct horse battery")).toEqual({ ok: false, reason: "wrong" });
    expect(await passwordLogin(db, "Cole", "Correct horse battery")).toEqual({ ok: false, reason: "wrong" });
    expect(await db.user.count()).toBe(0);
    expect(await db.session.count()).toBe(0);
  });

  it("is off until both settings exist", async () => {
    delete process.env.OWNER_PASSWORD;
    expect(await passwordLogin(db, "Cole", "")).toEqual({ ok: false, reason: "not_configured" });
    process.env.OWNER_PASSWORD = "x";
    delete process.env.OWNER_USERNAME;
    expect(await passwordLogin(db, "", "x")).toEqual({ ok: false, reason: "not_configured" });
  });

  it("uses a placeholder account when OWNER_EMAIL isn't set, and turns a demoted owner back into Owner", async () => {
    delete process.env.OWNER_EMAIL;
    await db.user.create({ data: { email: OWNER_FALLBACK_EMAIL, role: "Editor", disabled: true } });
    const res = await passwordLogin(db, "Cole", "correct horse battery");
    expect(res.ok && res.user).toMatchObject({ email: OWNER_FALLBACK_EMAIL, role: "Owner" });
  });

  it("sessions last SESSION_HOURS and are not extended by use", async () => {
    const res = await passwordLogin(db, "Cole", "correct horse battery");
    if (!res.ok) throw new Error("sign-in failed");
    const s1 = await db.session.findFirstOrThrow();
    const hours = (s1.expiresAt.getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(SESSION_HOURS - 0.1);
    expect(hours).toBeLessThanOrEqual(SESSION_HOURS);
    await userForSession(db, res.sessionToken);
    expect((await db.session.findFirstOrThrow()).expiresAt).toEqual(s1.expiresAt);
    await db.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await userForSession(db, res.sessionToken)).toBeNull();
  });
});

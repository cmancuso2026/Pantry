import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { confirmLogin, endSession, requestLogin, sha256, userForSession } from "../src/server/auth";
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

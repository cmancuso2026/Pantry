import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { SessionUser } from "../src/server/auth";
import type { Mail } from "../src/server/mail";
import { canViewMedia } from "../src/server/media-access";
import { inviteEditor, listUsers, setUserDisabled } from "../src/server/users";
import { testDb, wipe } from "./helpers";

const db = testDb();
afterAll(() => db.$disconnect());
const outbox: Mail[] = [];
const mailer = async (m: Mail) => void outbox.push(m);
let owner: SessionUser;

beforeEach(async () => {
  await wipe(db);
  outbox.length = 0;
  const o = await db.user.create({ data: { email: "o@test", role: "Owner", name: "Olive" } });
  owner = { id: o.id, email: o.email, name: o.name, role: "Owner" };
});

describe("editor invites", () => {
  it("invites, emails a link, removes (ends sessions) and re-invites", async () => {
    expect(await inviteEditor(db, owner, { email: " New@Test ", name: "Cole" }, mailer, "https://p.test")).toEqual({ sent: true });
    expect(outbox[0]!.subject).toBe("You're invited to Pantry");
    const u = (await listUsers(db)).find((x) => x.email === "new@test")!;
    expect(u).toMatchObject({ role: "Editor", name: "Cole", disabled: false });
    await expect(inviteEditor(db, owner, { email: "new@test", name: null }, mailer, "u")).rejects.toMatchObject({ status: 409 });

    await db.session.create({ data: { id: "s1", userId: u.id, expiresAt: new Date(Date.now() + 1e6) } });
    await setUserDisabled(db, owner, u.id, true);
    expect(await db.session.count({ where: { userId: u.id } })).toBe(0);
    expect(await inviteEditor(db, owner, { email: "new@test", name: null }, mailer, "u")).toEqual({ sent: true });
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).disabled).toBe(false);
  });
  it("only the owner manages editors, and the owner can't be removed", async () => {
    const e = await db.user.create({ data: { email: "e@test", role: "Editor" } });
    const ed: SessionUser = { id: e.id, email: e.email, name: null, role: "Editor" };
    await expect(inviteEditor(db, ed, { email: "x@test", name: null }, mailer, "u")).rejects.toMatchObject({ status: 403 });
    await expect(setUserDisabled(db, owner, owner.id, true)).rejects.toMatchObject({ status: 409 });
    await expect(inviteEditor(db, owner, { email: "o@test", name: null }, mailer, "u")).rejects.toMatchObject({ status: 409 });
  });
});

describe("media access", () => {
  it("is public only for published recipes; otherwise owner or the submitter", async () => {
    await db.category.create({ data: { id: "c", label: "C", icon: "i", position: 0 } });
    await db.recipe.create({ data: { id: "r", title: "T", description: "", icon: "i", categoryId: "c", sourceLabel: "s", status: "Draft" } });
    const e = await db.user.create({ data: { email: "e@test", role: "Editor" } });
    const sub = await db.submission.create({ data: { type: "NewRecipe", submitterName: "E", submitterUserId: e.id, rawInputs: {} } });
    const m = await db.media.create({ data: { kind: "source", storageKey: "k", contentType: "image/jpeg", width: 1, height: 1, bytes: 1, submissionId: sub.id, recipeId: "r" } });
    const anon = { user: null, role: "Viewer" as const };
    const editor = { user: { id: e.id, email: e.email, name: null, role: "Editor" as const }, role: "Editor" as const };
    const other = { user: { id: "x", email: "x", name: null, role: "Editor" as const }, role: "Editor" as const };
    expect((await canViewMedia(db, m, anon)).ok).toBe(false);
    expect((await canViewMedia(db, m, other)).ok).toBe(false);
    expect((await canViewMedia(db, m, editor)).ok).toBe(true);
    expect(await canViewMedia(db, m, { user: owner, role: "Owner" })).toEqual({ ok: true, isPublic: false });
    await db.recipe.update({ where: { id: "r" }, data: { status: "Published" } });
    expect(await canViewMedia(db, m, anon)).toEqual({ ok: true, isPublic: true });
  });
});

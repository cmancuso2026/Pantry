/**
 * Editor management (Owner only). Invites create the user, then send a sign-in
 * link. Removing an Editor disables the account and ends their sessions; their
 * recipes and revisions stay (nothing is deleted).
 */
import type { PrismaClient } from "@prisma/client";
import { normalizeEmail, requestLogin, type SessionUser } from "./auth";
import type { Mailer } from "./mail";
import { SubmissionError } from "./submissions";

const ownerOnly = (by: SessionUser) => {
  if (by.role !== "Owner") throw new SubmissionError("Only the owner can manage editors.", 403);
};

export async function listUsers(db: PrismaClient) {
  const users = await db.user.findMany({ orderBy: [{ role: "asc" }, { createdAt: "asc" }] });
  return users.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    disabled: u.disabled,
    createdAt: u.createdAt.toISOString(),
    lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
  }));
}

export async function inviteEditor(db: PrismaClient, by: SessionUser, input: { email: string; name: string | null }, mailer: Mailer, appUrl: string) {
  ownerOnly(by);
  const email = normalizeEmail(input.email);
  const existing = await db.user.findUnique({ where: { email } });
  if (existing?.role === "Owner") throw new SubmissionError("That's the owner's address.", 409);
  if (existing && !existing.disabled) throw new SubmissionError("That person already has access.", 409);
  const name = input.name?.trim() || null;
  if (existing) await db.user.update({ where: { id: existing.id }, data: { disabled: false, name: name ?? existing.name, invitedById: by.id } });
  else await db.user.create({ data: { email, name, role: "Editor", invitedById: by.id } });
  const { sent } = await requestLogin(db, email, mailer, appUrl, "invite");
  return { sent };
}

export async function setUserDisabled(db: PrismaClient, by: SessionUser, id: string, disabled: boolean) {
  ownerOnly(by);
  const u = await db.user.findUnique({ where: { id } });
  if (!u) throw new SubmissionError("Not found", 404);
  if (u.role === "Owner") throw new SubmissionError("The owner can't be removed.", 409);
  await db.$transaction([db.user.update({ where: { id }, data: { disabled } }), ...(disabled ? [db.session.deleteMany({ where: { userId: id } })] : [])]);
}

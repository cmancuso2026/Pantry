/**
 * Request-scoped viewer lookup (session cookie → user + role).
 */
import { cookies } from "next/headers";
import { cache } from "react";
import { prisma } from "./db";
import { env } from "./env";
import { SESSION_COOKIE, userForSession, type SessionUser } from "./auth";

export type ViewerRole = "Owner" | "Editor" | "Viewer";
export interface Viewer {
  user: SessionUser | null;
  role: ViewerRole;
}

const DEMO_USER: SessionUser = { id: "demo-owner", email: "demo@example.invalid", name: "Demo visitor", role: "Owner" };

export const getViewer = cache(async (): Promise<Viewer> => {
  if (env.demo) return { user: DEMO_USER, role: "Owner" }; // SPEC §10: every demo visitor is the Owner
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await userForSession(prisma, token);
  return { user, role: user?.role ?? "Viewer" };
});

export async function isOwner(): Promise<boolean> {
  return (await getViewer()).role === "Owner";
}

export async function isEditorOrOwner(): Promise<boolean> {
  const r = (await getViewer()).role;
  return r === "Owner" || r === "Editor";
}

/** For admin pages: the signed-in Owner/Editor, or a redirect to sign-in. */
export async function requireStaff(): Promise<Viewer & { user: SessionUser }> {
  const v = await getViewer();
  if (!v.user || v.role === "Viewer") {
    const { redirect } = await import("next/navigation");
    redirect("/signin");
  }
  return v as Viewer & { user: SessionUser };
}

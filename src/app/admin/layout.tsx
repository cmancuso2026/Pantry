import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { queueCount } from "@/server/review";
import { AdminNav } from "./AdminNav";
import { SignOutButton } from "./SignOutButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin · Pantry" };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireStaff();
  const owner = viewer.role === "Owner";
  const [drafts, queue] = await Promise.all([
    prisma.submission.count({ where: { status: { in: ["Pending", "ChangesRequested"] }, submittedForReview: false, ...(owner ? { submitterUserId: { not: null } } : { submitterUserId: viewer.user.id }) } }),
    owner ? queueCount(prisma) : Promise.resolve(0),
  ]);
  return (
    <div className="wrap no-nav">
      <div className="top">
        <div className="brand">
          <h1>
            <a href="/" style={{ color: "inherit", textDecoration: "none" }}>
              Pantry
            </a>
          </h1>
          <p>
            Signed in as {viewer.user.name || viewer.user.email} · {viewer.role}
          </p>
        </div>
        <div className="topactions">
          <a className="pillbtn" href="/">
            ← Back to recipes
          </a>
          <SignOutButton demo={viewer.user.id === "demo-owner"} />
        </div>
      </div>
      <AdminNav owner={owner} drafts={drafts} queue={queue} />
      {children}
    </div>
  );
}

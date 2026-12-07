import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { SubmissionRows } from "@/components/admin/SubmissionRows";

export const dynamic = "force-dynamic";

/** Drafts: staff work in progress (suggestions live in the review queue). */
export default async function AdminHome() {
  const viewer = await requireStaff();
  const owner = viewer.role === "Owner";
  const scope = owner ? { submitterUserId: { not: null } } : { submitterUserId: viewer.user.id };
  const [open, closed] = await Promise.all([
    prisma.submission.findMany({ where: { status: { in: ["Pending", "ChangesRequested"] }, ...scope }, include: { media: true }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.submission.findMany({ where: { status: { in: ["Approved", "Declined", "Discarded"] }, ...scope }, include: { media: true }, orderBy: { updatedAt: "desc" }, take: 20 }),
  ]);
  const targets = Object.fromEntries(
    (await prisma.recipe.findMany({ where: { id: { in: [...open, ...closed].map((s) => s.targetRecipeId).filter((x): x is string => !!x) } }, select: { id: true, title: true } })).map((r) => [r.id, r.title]),
  );
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>Drafts</h2>
          <a className="primary" href="/admin/add" style={{ textDecoration: "none" }}>
            + Add recipe
          </a>
        </div>
        {open.length ? <SubmissionRows list={open} targets={targets} /> : <p className="empty">Nothing in progress. Add a recipe from a photo, a link, or pasted text.</p>}
      </section>
      {closed.length ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Recently finished</h2>
          </div>
          <SubmissionRows list={closed} targets={targets} />
        </section>
      ) : null}
    </>
  );
}

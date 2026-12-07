import { notFound } from "next/navigation";
import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { queueWhere } from "@/server/review";
import { SubmissionRows } from "@/components/admin/SubmissionRows";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review queue · Pantry" };

/** The Owner's review queue (SPEC §7). */
export default async function QueuePage() {
  const viewer = await requireStaff();
  if (viewer.role !== "Owner") notFound();
  const [queue, waiting, decided] = await Promise.all([
    prisma.submission.findMany({ where: queueWhere, include: { media: true }, orderBy: { sentAt: "asc" } }),
    prisma.submission.findMany({ where: { status: "ChangesRequested" }, include: { media: true }, orderBy: { decidedAt: "desc" }, take: 50 }),
    prisma.submission.findMany({ where: { status: { in: ["Approved", "Declined"] }, sentAt: { not: null } }, include: { media: true }, orderBy: { decidedAt: "desc" }, take: 20 }),
  ]);
  const all = [...queue, ...waiting, ...decided];
  const targets = Object.fromEntries(
    (await prisma.recipe.findMany({ where: { id: { in: all.map((s) => s.targetRecipeId).filter((x): x is string => !!x) } }, select: { id: true, title: true } })).map((r) => [r.id, r.title]),
  );
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>Review queue</h2>
          <p>Suggestions from visitors and editors, oldest first.</p>
        </div>
        {queue.length ? <SubmissionRows list={queue} targets={targets} /> : <p className="empty">Nothing to review.</p>}
      </section>
      {waiting.length ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Waiting on the submitter</h2>
          </div>
          <SubmissionRows list={waiting} targets={targets} />
        </section>
      ) : null}
      {decided.length ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Recently decided</h2>
          </div>
          <SubmissionRows list={decided} targets={targets} />
        </section>
      ) : null}
    </>
  );
}

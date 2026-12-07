import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { submissionView } from "@/server/submission-view";

export const dynamic = "force-dynamic";

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
};

export default async function AdminHome() {
  const viewer = await requireStaff();
  const owner = viewer.role === "Owner";
  const mine = owner ? {} : { submitterUserId: viewer.user!.id };
  const [open, closed] = await Promise.all([
    prisma.submission.findMany({ where: { status: { in: ["Pending", "ChangesRequested"] }, ...mine }, include: { media: true }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.submission.findMany({ where: { status: { in: ["Approved", "Declined", "Discarded"] }, ...mine }, include: { media: true }, orderBy: { updatedAt: "desc" }, take: 20 }),
  ]);
  const rows = (list: typeof open) =>
    list.map((s) => {
      const v = submissionView(s);
      const title = v.draft?.recipe.title || v.inputs.fetchedTitle || (v.media.length ? `${v.media.length} photo${v.media.length > 1 ? "s" : ""}` : v.inputs.url || "Pasted text");
      const st = v.extraction?.status;
      const reading = st === "pending" || st === "running";
      return (
        <li key={v.id}>
          <div className="lead">
            {v.media[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="thumb" src={`/media/${v.media[0].id}`} alt="" />
            ) : null}
            <div>
              <a className="t" href={v.status === "Approved" && v.publishedRecipeId ? `/r/${v.publishedRecipeId}` : `/admin/review/${v.id}`}>
                {title}
              </a>
              <small>
                {v.submitterName} · {ago(v.createdAt)}
              </small>
            </div>
          </div>
          <span className={`tag${v.status === "Approved" ? " ok" : v.status === "Discarded" ? " muted" : ""}`}>
            {reading ? "Reading…" : v.submittedForReview ? "Waiting for owner" : v.status === "Pending" ? (st === "failed" ? "Needs manual entry" : "Ready to review") : v.status === "Approved" ? "Published" : v.status}
          </span>
        </li>
      );
    });
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>Drafts</h2>
          <a className="primary" href="/admin/add" style={{ textDecoration: "none" }}>
            + Add recipe
          </a>
        </div>
        {open.length ? <ul className="admin-list">{rows(open)}</ul> : <p className="empty">Nothing waiting. Add a recipe from a photo, a link, or pasted text.</p>}
      </section>
      {closed.length ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Recently finished</h2>
          </div>
          <ul className="admin-list">{rows(closed)}</ul>
        </section>
      ) : null}
    </>
  );
}

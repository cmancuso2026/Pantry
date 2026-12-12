import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { listTags } from "@/server/views";
import { StatusSelect } from "./StatusSelect";
import { TagPicker } from "./TagPicker";
import { SubmissionRows } from "@/components/admin/SubmissionRows";

export const dynamic = "force-dynamic";

export default async function RecipesAdmin() {
  const viewer = await requireStaff();
  const owner = viewer.role === "Owner";
  const recipes = await prisma.recipe.findMany({
    where: owner ? {} : { createdById: viewer.user!.id },
    include: { category: true, tags: true, _count: { select: { revisions: true, media: true } } },
    orderBy: [{ status: "asc" }, { category: { position: "asc" } }, { position: "asc" }],
  });
  // Unfinished drafts (the old Drafts tab): only shown when there are any.
  const drafts = await prisma.submission.findMany({
    where: { status: { in: ["Pending", "ChangesRequested"] }, ...(owner ? { submitterUserId: { not: null } } : { submitterUserId: viewer.user!.id }) },
    include: { media: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const draftTargets = Object.fromEntries(
    (await prisma.recipe.findMany({ where: { id: { in: drafts.map((d) => d.targetRecipeId).filter((x): x is string => !!x) } }, select: { id: true, title: true } })).map((r) => [r.id, r.title]),
  );
  const tags = owner ? (await listTags(prisma)).map((t) => ({ id: t.id, label: t.label })) : [];
  const label = (id: string) => tags.find((t) => t.id === id)?.label ?? id;
  return (
    <>
    {drafts.length ? (
      <section className="panel" id="unfinished">
        <div className="panel-head">
          <h2>Unfinished</h2>
          <p>Recipes you started adding but haven&apos;t published yet.</p>
        </div>
        <SubmissionRows list={drafts} targets={draftTargets} />
      </section>
    ) : null}
    <section className="panel">
      <div className="panel-head">
        <h2>{owner ? "All recipes" : "Recipes you added"}</h2>
        <p>{owner ? "Edit any recipe, see its history, or hide it." : "You can edit recipes you added. Changes are saved as new versions."}</p>
      </div>
      {recipes.length ? (
        <ul className="admin-list">
          {recipes.map((r) => (
            <li key={r.id} data-recipe={r.id}>
              <div>
                <a className="t" href={r.status === "Published" ? `/r/${r.id}` : `/admin/recipes/${r.id}/edit`}>
                  {r.title}
                </a>
                <small>
                  {r.category.label} · {r._count.revisions} version{r._count.revisions === 1 ? "" : "s"}
                  {r._count.media ? ` · ${r._count.media} original${r._count.media === 1 ? "" : "s"}` : ""}
                  {r.tags.length ? (
                    <span className="rtags">
                      {r.tags.map((t) => (
                        <span key={t.tagId} className="tag muted">
                          {label(t.tagId)}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </small>
              </div>
              <div className="actions">
                {owner ? <TagPicker id={r.id} title={r.title} tags={tags} initial={r.tags.map((t) => t.tagId)} /> : null}
                {owner ? <StatusSelect id={r.id} status={r.status} /> : <span className={`tag${r.status === "Published" ? " ok" : " muted"}`}>{r.status}</span>}
                <a className="secondary" href={`/admin/recipes/${r.id}/edit`}>
                  Edit
                </a>
                <a className="secondary" href={`/admin/recipes/${r.id}/history`}>
                  History
                </a>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">
          No recipes yet. <a href="/admin/add">Add one</a>.
        </p>
      )}
    </section>
    </>
  );
}

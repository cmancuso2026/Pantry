import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { listTags } from "@/server/views";
import { StatusSelect } from "./StatusSelect";
import { TagPicker } from "./TagPicker";

export const dynamic = "force-dynamic";

export default async function RecipesAdmin() {
  const viewer = await requireStaff();
  const owner = viewer.role === "Owner";
  const recipes = await prisma.recipe.findMany({
    where: owner ? {} : { createdById: viewer.user!.id },
    include: { category: true, tags: true, _count: { select: { revisions: true, media: true } } },
    orderBy: [{ status: "asc" }, { category: { position: "asc" } }, { position: "asc" }],
  });
  const tags = owner ? (await listTags(prisma)).map((t) => ({ id: t.id, label: t.label })) : [];
  const label = (id: string) => tags.find((t) => t.id === id)?.label ?? id;
  return (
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
  );
}

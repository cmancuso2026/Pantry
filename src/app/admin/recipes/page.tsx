import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { listTags } from "@/server/views";
import { RecipesTable } from "./RecipesTable";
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
        <p>{recipes.length} recipes{owner ? "" : ". Changes are saved as new versions."}</p>
      </div>
      {recipes.length ? (
        <RecipesTable
          owner={owner}
          tags={tags}
          rows={recipes.map((r) => ({
            id: r.id,
            title: r.title,
            category: r.category.label,
            status: r.status,
            versions: r._count.revisions,
            originals: r._count.media,
            tagIds: r.tags.map((t) => t.tagId),
          }))}
        />
      ) : (
        <p className="empty">
          No recipes yet. <a href="/admin/add">Add one</a>.
        </p>
      )}
    </section>
    </>
  );
}

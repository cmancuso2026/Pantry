import { notFound } from "next/navigation";
import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { canEdit, listRevisions } from "@/server/recipe-admin";
import { getVocab } from "@/server/vocab";
import { summarizeChanges } from "@/lib/recipe/changes";
import { snapshotToDraft } from "@/lib/recipe/draft";
import { HistoryList } from "./HistoryList";

export const dynamic = "force-dynamic";
export const metadata = { title: "History · Pantry" };

export default async function HistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await requireStaff();
  const recipe = await prisma.recipe.findUnique({ where: { id }, select: { title: true } });
  if (!recipe || !(await canEdit(prisma, viewer.user!, id))) notFound();
  const revs = await listRevisions(prisma, id);
  const items = revs.map((r, i) => {
    const prev = revs[i + 1];
    return {
      id: r.id,
      createdAt: r.createdAt,
      reason: r.reason,
      author: r.author,
      changes: prev ? summarizeChanges(prev.snapshot, r.snapshot) : ["First version"],
      recipe: snapshotToDraft(r.snapshot),
    };
  });
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>History · {recipe.title}</h2>
        <p>
          Every change is kept. <a href={`/admin/recipes/${id}/edit`}>Edit</a>
        </p>
      </div>
      <HistoryList recipeId={id} items={items} canRestore={viewer.role === "Owner"} vocab={await getVocab()} />
    </section>
  );
}

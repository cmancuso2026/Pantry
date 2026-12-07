import { notFound } from "next/navigation";
import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { canEdit } from "@/server/recipe-admin";
import { getRecipe } from "@/server/recipes";
import { getVocab } from "@/server/vocab";
import { snapshotToDraft } from "@/lib/recipe/draft";
import { EditClient } from "./EditClient";
import { ProposeEdit } from "./ProposeEdit";

export const dynamic = "force-dynamic";
export const metadata = { title: "Edit recipe · Pantry" };

export default async function EditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await requireStaff();
  const recipe = await getRecipe(prisma, id);
  if (!recipe) notFound();
  if (!(await canEdit(prisma, viewer.user, id))) return <ProposeEdit id={id} title={recipe.title} />;
  const media = await prisma.media.findMany({ where: { recipeId: id, kind: "source" }, orderBy: { position: "asc" }, select: { id: true, width: true, height: true } });
  return <EditClient id={id} status={recipe.status} initial={snapshotToDraft(recipe)} vocab={await getVocab()} media={media} />;
}

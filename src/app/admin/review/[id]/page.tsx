import { notFound } from "next/navigation";
import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { getRecipe } from "@/server/recipes";
import { submissionView } from "@/server/submission-view";
import { loadSubmissionFor, SubmissionError } from "@/server/submissions";
import { getVocab } from "@/server/vocab";
import { snapshotToDraft } from "@/lib/recipe/draft";
import { ReviewClient } from "./ReviewClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review · Pantry" };

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await requireStaff();
  let sub;
  try {
    sub = await loadSubmissionFor(prisma, id, viewer.user);
  } catch (e) {
    if (e instanceof SubmissionError) notFound();
    throw e;
  }
  let base = null;
  let baseMoved = false;
  if (sub.type === "EditRecipe" && sub.targetRecipeId) {
    const current = await getRecipe(prisma, sub.targetRecipeId);
    base = current ? snapshotToDraft(current) : null;
    const latest = await prisma.recipeRevision.findFirst({ where: { recipeId: sub.targetRecipeId }, orderBy: { createdAt: "desc" }, select: { id: true } });
    baseMoved = !!sub.baseRevisionId && !!latest && latest.id !== sub.baseRevisionId;
  }
  return <ReviewClient initial={submissionView(sub)} vocab={await getVocab()} owner={viewer.role === "Owner"} base={base} baseMoved={baseMoved} />;
}

import { notFound } from "next/navigation";
import { prisma } from "@/server/db";
import { requireStaff } from "@/server/owner";
import { submissionView } from "@/server/submission-view";
import { loadSubmissionFor, SubmissionError } from "@/server/submissions";
import { getVocab } from "@/server/vocab";
import { ReviewClient } from "./ReviewClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review · Pantry" };

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await requireStaff();
  let sub;
  try {
    sub = await loadSubmissionFor(prisma, id, viewer.user!);
  } catch (e) {
    if (e instanceof SubmissionError) notFound();
    throw e;
  }
  return <ReviewClient initial={submissionView(sub)} vocab={await getVocab()} owner={viewer.role === "Owner"} />;
}

/** What the review screen needs about a submission (no storage keys, no raw HTML). */
import type { Media, Submission } from "@prisma/client";
import { DraftSchema, type Draft } from "@/lib/recipe/draft";
import type { ExtractionState, RawInputs } from "./submissions";

export interface SubmissionView {
  id: string;
  status: Submission["status"];
  submittedForReview: boolean;
  submitterName: string;
  createdAt: string;
  publishedRecipeId: string | null;
  inputs: { text: string | null; url: string | null; fetchedUrl: string | null; fetchedTitle: string | null; fetchError: string | null; pageSnapshot: boolean };
  media: { id: string; width: number; height: number }[];
  extraction: ExtractionState | null;
  draft: Draft | null;
}

export function submissionView(sub: Submission & { media: Media[] }): SubmissionView {
  const raw = sub.rawInputs as unknown as RawInputs;
  const parsed = sub.proposed ? DraftSchema.safeParse(sub.proposed) : null;
  return {
    id: sub.id,
    status: sub.status,
    submittedForReview: sub.submittedForReview,
    submitterName: sub.submitterName,
    createdAt: sub.createdAt.toISOString(),
    publishedRecipeId: sub.publishedRecipeId,
    inputs: {
      text: raw.text,
      url: raw.url,
      fetchedUrl: raw.fetched?.finalUrl ?? null,
      fetchedTitle: raw.fetched?.title ?? null,
      fetchError: raw.fetchError ?? null,
      pageSnapshot: !!raw.fetched?.htmlKey,
    },
    media: sub.media.filter((m) => m.kind === "source").map((m) => ({ id: m.id, width: m.width, height: m.height })),
    extraction: (sub.extraction as unknown as ExtractionState) ?? null,
    draft: parsed?.success ? parsed.data : null,
  };
}

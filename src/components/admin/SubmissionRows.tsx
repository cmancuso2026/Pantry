import type { Media, Submission } from "@prisma/client";
import { submissionView } from "@/server/submission-view";

export const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
};

export function SubmissionRows({ list, targets }: { list: (Submission & { media: Media[] })[]; targets?: Record<string, string> }) {
  return (
    <ul className="admin-list">
      {list.map((s) => {
        const v = submissionView(s);
        const edit = v.type === "EditRecipe";
        const title =
          (edit && v.targetRecipeId ? targets?.[v.targetRecipeId] : null) ||
          v.draft?.recipe.title ||
          v.inputs.fetchedTitle ||
          (v.media.length ? `${v.media.length} photo${v.media.length > 1 ? "s" : ""}` : v.inputs.url || "Pasted text");
        const st = v.extraction?.status;
        const reading = st === "pending" || st === "running";
        const label = reading
          ? "Reading…"
          : v.status === "Approved"
            ? edit
              ? "Applied"
              : "Published"
            : v.status === "ChangesRequested"
              ? "Changes requested"
              : v.status !== "Pending"
                ? v.status
                : v.submittedForReview
                  ? "Waiting for review"
                  : st === "failed"
                    ? "Needs manual entry"
                    : "Draft";
        return (
          <li key={v.id} data-submission={v.id}>
            <div className="lead">
              {v.media[0] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="thumb" src={`/media/${v.media[0].id}`} alt="" />
              ) : null}
              <div>
                <a className="t" href={v.status === "Approved" && v.publishedRecipeId ? `/r/${v.publishedRecipeId}` : `/admin/review/${v.id}`}>
                  {edit ? `Edit: ${title}` : title}
                </a>
                <small>
                  {edit ? "Edit" : "New"} · {v.submitterName}
                  {v.isSuggestion ? " (suggestion)" : ""} · {ago(v.sentAt ?? v.createdAt)}
                </small>
              </div>
            </div>
            <span className={`tag${v.status === "Approved" ? " ok" : v.status === "Discarded" || v.status === "Declined" ? " muted" : ""}`}>{label}</span>
          </li>
        );
      })}
    </ul>
  );
}

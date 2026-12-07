"use client";

import { useEffect, useRef, useState } from "react";
import { DraftEditor, type EditorVocab } from "@/components/admin/DraftEditor";
import { DraftPreview } from "@/components/admin/DraftPreview";
import { DiffView, ExtractionNotices, isReading, SourcesPanel } from "@/components/admin/ReviewParts";
import { openFlag, type Draft, type DraftRecipe } from "@/lib/recipe/draft";
import type { SubmissionView } from "@/server/submission-view";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body !== undefined ? { "Content-Type": "application/json" } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

interface Props {
  initial: SubmissionView;
  vocab: EditorVocab;
  owner: boolean;
  /** For edits: the recipe as it is now. */
  base: DraftRecipe | null;
  /** For edits: the recipe changed after the edit was suggested. */
  baseMoved: boolean;
}

export function ReviewClient({ initial, vocab, owner, base, baseMoved }: Props) {
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState<Draft | null>(initial.draft);
  const submitted = useRef(initial.draft ? JSON.stringify(initial.draft.recipe) : "");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tab, setTab] = useState<"edit" | "changes" | "preview">(initial.type === "EditRecipe" ? "changes" : "edit");
  const [note, setNote] = useState("");
  const [deciding, setDeciding] = useState<null | "decline" | "changes">(null);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useEffect(() => {
    if (!isReading(view)) return;
    const t = setInterval(async () => {
      const r = await call(`/api/submissions/${view.id}`, "GET");
      if (!r.ok) return;
      const v = r.data as SubmissionView;
      setView(v);
      if (!isReading(v) && !dirtyRef.current) {
        setDraft(v.draft);
        submitted.current = v.draft ? JSON.stringify(v.draft.recipe) : "";
      }
    }, 2000);
    return () => clearInterval(t);
  }, [view]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, []);

  const open = view.status === "Pending" || view.status === "ChangesRequested";
  /** Owner deciding on something in the review queue. */
  const queueItem = owner && view.status === "Pending" && view.submittedForReview;
  /** A suggester's (no account) work the Owner can look at but not act on yet. */
  const waitingOnSuggester = view.isSuggestion && open && !queueItem;
  const editable = open && !waitingOnSuggester;
  const changedByOwner = !!draft && JSON.stringify(draft.recipe) !== submitted.current;

  const leave = (href: string) => {
    dirtyRef.current = false;
    location.href = href;
  };

  const save = async () => {
    if (!draft) return;
    setBusy("save");
    setMsg(null);
    const r = await call(`/api/submissions/${view.id}`, "PUT", draft);
    setBusy(null);
    if (r.ok) {
      setDirty(false);
      submitted.current = JSON.stringify(draft.recipe);
      setMsg({ ok: true, text: "Draft saved." });
    } else setMsg({ ok: false, text: r.data.error ?? "Couldn't save." });
  };

  const publish = async (endpoint: "publish" | "approve") => {
    if (!draft) return;
    setBusy("publish");
    setMsg(null);
    setProblems([]);
    const r = await call(`/api/submissions/${view.id}/${endpoint}`, "POST", draft);
    setBusy(null);
    if (r.ok && r.data.status === "published") leave(`/r/${r.data.recipeId}`);
    else if (r.ok && r.data.status === "submitted_for_review") {
      setDirty(false);
      setView({ ...view, submittedForReview: true, sentAt: view.sentAt ?? new Date().toISOString() });
      setMsg({ ok: true, text: "Sent to the owner for review." });
    } else if (r.status === 422) setProblems(r.data.problems ?? []);
    else setMsg({ ok: false, text: r.data.error ?? "Couldn't publish." });
  };

  const decide = async (kind: "decline" | "changes") => {
    if (kind === "changes" && !note.trim()) {
      setMsg({ ok: false, text: "Say what should change." });
      return;
    }
    setBusy(kind);
    const r = await call(`/api/submissions/${view.id}/${kind === "decline" ? "decline" : "request-changes"}`, "POST", { note: note.trim() || null });
    setBusy(null);
    if (r.ok) leave("/admin/review");
    else setMsg({ ok: false, text: r.data.error ?? "Couldn't save that." });
  };

  const discard = async () => {
    if (!confirm("Discard this draft? The originals are kept, but it won't be published.")) return;
    setBusy("discard");
    const r = await call(`/api/submissions/${view.id}/discard`, "POST");
    setBusy(null);
    if (r.ok) leave("/admin");
    else setMsg({ ok: false, text: r.data.error ?? "Couldn't discard." });
  };

  const reread = async () => {
    if (!confirm("Read the originals again with AI? This replaces the current draft and your edits.")) return;
    setBusy("reread");
    const r = await call(`/api/submissions/${view.id}/reextract`, "POST");
    setBusy(null);
    if (r.ok) {
      setDirty(false);
      setView({ ...view, extraction: { status: "pending" } });
    } else setMsg({ ok: false, text: r.data.error ?? "Couldn't start." });
  };

  const markShoppingChecked = () => {
    if (!draft) return;
    const d = structuredClone(draft);
    for (const [k, f] of Object.entries(d.flags)) if (k.endsWith(".shopping") && openFlag(f)) d.flags[k] = { ...f, reviewed: true };
    setDraft(d);
    setDirty(true);
  };

  const openCount = draft ? Object.values(draft.flags).filter(openFlag).length : 0;
  const isEdit = view.type === "EditRecipe";

  return (
    <div className="review">
      <SourcesPanel view={view} staff title={isEdit ? "Suggested edit" : "Original"} />

      <section className="editor" aria-label="Recipe draft">
        <div className="actions">
          <span className="tag">{isEdit ? "Edit" : "New recipe"}</span>
          {view.isSuggestion ? <span className="tag muted">Suggestion</span> : null}
          {isEdit && view.targetRecipeId ? (
            <a className="linkbtn" href={`/r/${view.targetRecipeId}`} target="_blank" rel="noopener">
              Current recipe
            </a>
          ) : null}
        </div>
        {!open ? (
          <p className="notice">
            {view.status === "Approved" && view.publishedRecipeId ? (
              <>
                {isEdit ? "Applied" : "Published"}. <a href={`/r/${view.publishedRecipeId}`}>View the recipe</a>.
              </>
            ) : (
              <>This submission was {view.status.toLowerCase()}. The originals are kept.</>
            )}
            {view.reviewerNote && view.status === "Declined" ? <> Note: {view.reviewerNote}</> : null}
          </p>
        ) : null}
        {view.status === "ChangesRequested" ? (
          <p className="notice warn">
            Changes requested{view.reviewerNote ? `: ${view.reviewerNote}` : "."} {view.isSuggestion ? "Waiting for the suggester to send it again." : ""}
          </p>
        ) : null}
        {waitingOnSuggester && view.status === "Pending" ? <p className="notice">The suggester hasn&apos;t sent this yet.</p> : null}
        {isEdit && baseMoved && open ? <p className="notice warn">The recipe changed after this edit was suggested. Check the changes below against the current version.</p> : null}

        <ExtractionNotices view={view} draft={draft} open={editable} onMarkShopping={markShoppingChecked} />

        {draft && !isReading(view) ? (
          <>
            <div className="tabs" role="tablist">
              {isEdit && base ? (
                <button type="button" role="tab" aria-selected={tab === "changes"} onClick={() => setTab("changes")}>
                  Changes
                </button>
              ) : null}
              <button type="button" role="tab" aria-selected={tab === "edit"} onClick={() => setTab("edit")}>
                Edit
              </button>
              <button type="button" role="tab" aria-selected={tab === "preview"} onClick={() => setTab("preview")}>
                Preview
              </button>
            </div>

            {tab === "changes" && base ? (
              <DiffView before={base} after={draft.recipe} />
            ) : tab === "edit" ? (
              <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                <DraftEditor
                  draft={draft}
                  vocab={vocab}
                  onChange={(d) => {
                    setDraft(d);
                    setDirty(true);
                    setProblems([]);
                  }}
                />
              </fieldset>
            ) : (
              <DraftPreview recipe={draft.recipe} vocab={vocab} originals={isEdit ? undefined : view.media} />
            )}

            {editable ? (
              <div className="stickybar">
                {problems.length ? (
                  <ul className="problems" role="alert" style={{ flexBasis: "100%" }}>
                    {problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                ) : null}
                {queueItem ? (
                  deciding ? (
                    <div className="decide" style={{ flexBasis: "100%" }}>
                      <textarea
                        className="txt"
                        aria-label={deciding === "decline" ? "Note to the submitter (optional)" : "What should change?"}
                        placeholder={deciding === "decline" ? "Note to the submitter (optional)" : "What should change? They'll get this by email if they left one."}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        maxLength={2000}
                      />
                      <div className="actions">
                        <button className="primary" type="button" disabled={!!busy} onClick={() => decide(deciding)}>
                          {deciding === "decline" ? "Decline" : "Send request"}
                        </button>
                        <button className="secondary" type="button" onClick={() => setDeciding(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button className="primary" type="button" onClick={() => publish("approve")} disabled={!!busy}>
                        {busy === "publish" ? "Approving…" : changedByOwner ? "Approve with changes" : "Approve"}
                      </button>
                      <button className="secondary" type="button" onClick={() => setDeciding("changes")} disabled={!!busy}>
                        Request changes
                      </button>
                      <button className="secondary danger" type="button" onClick={() => setDeciding("decline")} disabled={!!busy}>
                        Decline
                      </button>
                      {openCount ? <span className="status">{openCount} highlighted field{openCount > 1 ? "s" : ""} not checked yet</span> : null}
                    </>
                  )
                ) : (
                  <>
                    <button className="primary" type="button" onClick={() => publish("publish")} disabled={!!busy}>
                      {busy === "publish" ? "Publishing…" : isEdit && !owner ? "Send to owner" : view.submittedForReview && !owner ? "Send again" : "Publish"}
                    </button>
                    <button className="secondary" type="button" onClick={save} disabled={!!busy || !dirty}>
                      {busy === "save" ? "Saving…" : dirty ? "Save draft" : "Saved"}
                    </button>
                    {!isEdit ? (
                      <button className="secondary" type="button" onClick={reread} disabled={!!busy}>
                        Read again
                      </button>
                    ) : null}
                    <button className="secondary danger" type="button" onClick={discard} disabled={!!busy}>
                      Discard
                    </button>
                    {view.submittedForReview ? <span className="tag">Waiting for owner</span> : null}
                    {openCount ? <span className="status">{openCount} highlighted field{openCount > 1 ? "s" : ""} not checked yet</span> : null}
                  </>
                )}
                {msg ? <span className={`status ${msg.ok ? "ok" : "err"}`}>{msg.text}</span> : null}
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}

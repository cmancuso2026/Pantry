"use client";

import { useEffect, useRef, useState } from "react";
import { DraftEditor, type EditorVocab } from "@/components/admin/DraftEditor";
import { DraftPreview } from "@/components/admin/DraftPreview";
import { DiffView, ExtractionNotices, isReading, SourcesPanel } from "@/components/admin/ReviewParts";
import { openFlag, type Draft, type DraftRecipe } from "@/lib/recipe/draft";
import type { SubmissionView } from "@/server/submission-view";

export function SuggestClient({ initial, vocab, base }: { initial: SubmissionView; vocab: EditorVocab; base: DraftRecipe | null }) {
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState<Draft | null>(initial.draft);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState(initial.submitterNote ?? "");
  const [problems, setProblems] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tab, setTab] = useState<"edit" | "changes" | "preview">("edit");
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  useEffect(() => {
    if (!isReading(view)) return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/suggest/${view.id}`);
      if (!r.ok) return;
      const v = (await r.json()) as SubmissionView;
      setView(v);
      if (!isReading(v)) setDraft(v.draft);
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

  const editing = (view.status === "Pending" && !view.submittedForReview) || view.status === "ChangesRequested";
  const isEdit = view.type === "EditRecipe";

  const save = async () => {
    if (!draft) return;
    setBusy("save");
    const r = await fetch(`/api/suggest/${view.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
    setBusy(null);
    if (r.ok) {
      setDirty(false);
      setMsg({ ok: true, text: "Saved. You can come back to this on this device." });
    } else setMsg({ ok: false, text: (await r.json().catch(() => ({}))).error ?? "Couldn't save." });
  };

  const send = async () => {
    if (!draft) return;
    setBusy("send");
    setProblems([]);
    setMsg(null);
    const r = await fetch(`/api/suggest/${view.id}/send`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draft, note: note.trim() || null }) });
    const data = await r.json().catch(() => ({}));
    setBusy(null);
    if (r.ok) {
      setDirty(false);
      setView({ ...view, status: "Pending", submittedForReview: true, sentAt: new Date().toISOString() });
      scrollTo({ top: 0 });
    } else if (r.status === 422) setProblems(data.problems ?? []);
    else setMsg({ ok: false, text: data.error ?? "Couldn't send." });
  };

  if (!editing) {
    return (
      <section className="panel" role="status" data-testid="suggestion-status">
        {view.status === "Approved" ? (
          <>
            <h2 className="admin-h">It&apos;s in! 🎉</h2>
            <p>Cole added your {isEdit ? "edit" : "recipe"}.</p>
            {view.publishedRecipeId ? (
              <a className="primary" href={`/r/${view.publishedRecipeId}`} style={{ textDecoration: "none", display: "inline-block" }}>
                See the recipe
              </a>
            ) : null}
          </>
        ) : view.status === "Declined" || view.status === "Discarded" ? (
          <>
            <h2 className="admin-h">Not added this time</h2>
            <p>Thanks for sending it.{view.reviewerNote ? ` Note from Cole: ${view.reviewerNote}` : ""}</p>
          </>
        ) : (
          <>
            <h2 className="admin-h">Thanks, it&apos;s in review</h2>
            <p>Cole will look at your {isEdit ? "edit" : "recipe"} soon. If you left an email, you&apos;ll hear back when it&apos;s decided.</p>
            <a className="secondary" href="/">
              Back to recipes
            </a>
          </>
        )}
      </section>
    );
  }

  const openCount = draft ? Object.values(draft.flags).filter(openFlag).length : 0;
  return (
    <div className="review">
      {isEdit ? null : <SourcesPanel view={view} staff={false} title="What you sent" />}
      <section className="editor" aria-label="Your suggestion" style={isEdit ? { gridColumn: "1 / -1" } : undefined}>
        {view.status === "ChangesRequested" ? (
          <p className="notice warn" data-testid="changes-requested">
            Cole asked for a change{view.reviewerNote ? `: “${view.reviewerNote}”` : "."} Update it below and send it again.
          </p>
        ) : null}
        {!isEdit && !isReading(view) ? <p className="notice">Here&apos;s what we read. Fix anything that&apos;s wrong, fill in what&apos;s missing if you know it, then send it to Cole.</p> : null}
        {isEdit ? <p className="notice">Change anything that&apos;s wrong or missing. The Changes tab shows what you&apos;ve changed.</p> : null}
        <ExtractionNotices view={view} draft={draft} open />
        {draft && !isReading(view) ? (
          <>
            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "edit"} onClick={() => setTab("edit")}>
                Edit
              </button>
              {isEdit && base ? (
                <button type="button" role="tab" aria-selected={tab === "changes"} onClick={() => setTab("changes")}>
                  Changes
                </button>
              ) : null}
              <button type="button" role="tab" aria-selected={tab === "preview"} onClick={() => setTab("preview")}>
                Preview
              </button>
            </div>
            {tab === "edit" ? (
              <DraftEditor
                draft={draft}
                vocab={vocab}
                onChange={(d) => {
                  setDraft(d);
                  setDirty(true);
                  setProblems([]);
                }}
              />
            ) : tab === "changes" && base ? (
              <DiffView before={base} after={draft.recipe} />
            ) : (
              <DraftPreview recipe={draft.recipe} vocab={vocab} />
            )}
            <div className="field">
              <label htmlFor="s-note">Note to Cole (optional)</label>
              <textarea id="s-note" className="txt" style={{ minHeight: 70 }} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder={isEdit ? "What did you change, and why?" : "Where's it from? Any tips?"} />
            </div>
            <div className="stickybar">
              {problems.length ? (
                <ul className="problems" role="alert" style={{ flexBasis: "100%" }}>
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              ) : null}
              <button className="primary" type="button" onClick={send} disabled={!!busy}>
                {busy === "send" ? "Sending…" : "Send to Cole"}
              </button>
              <button className="secondary" type="button" onClick={save} disabled={!!busy || !dirty}>
                {dirty ? "Save for later" : "Saved"}
              </button>
              {openCount ? <span className="status">{openCount} highlighted field{openCount > 1 ? "s" : ""} to check</span> : null}
              {msg ? <span className={`status ${msg.ok ? "ok" : "err"}`}>{msg.text}</span> : null}
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}

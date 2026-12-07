"use client";

import { useEffect, useRef, useState } from "react";
import { DraftEditor, openFlagCount, type EditorVocab } from "@/components/admin/DraftEditor";
import { DraftPreview } from "@/components/admin/DraftPreview";
import { openFlag, type Draft } from "@/lib/recipe/draft";
import type { SubmissionView } from "@/server/submission-view";

const reading = (v: SubmissionView) => v.extraction?.status === "pending" || v.extraction?.status === "running";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export function ReviewClient({ initial, vocab, owner }: { initial: SubmissionView; vocab: EditorVocab; owner: boolean }) {
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState<Draft | null>(initial.draft);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Poll while the AI is reading.
  useEffect(() => {
    if (!reading(view)) return;
    const t = setInterval(async () => {
      const r = await call(`/api/submissions/${view.id}`, "GET");
      if (!r.ok) return;
      const v = r.data as SubmissionView;
      setView(v);
      if (!reading(v) && !dirtyRef.current) setDraft(v.draft);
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
  const ex = view.extraction;

  const save = async () => {
    if (!draft) return;
    setBusy("save");
    setMsg(null);
    const r = await call(`/api/submissions/${view.id}`, "PUT", draft);
    setBusy(null);
    if (r.ok) {
      setDirty(false);
      setMsg({ ok: true, text: "Draft saved." });
    } else setMsg({ ok: false, text: r.data.error ?? "Couldn't save." });
  };

  const publish = async () => {
    if (!draft) return;
    setBusy("publish");
    setMsg(null);
    setProblems([]);
    const r = await call(`/api/submissions/${view.id}/publish`, "POST", draft);
    setBusy(null);
    if (r.ok && r.data.status === "published") {
      setDirty(false);
      dirtyRef.current = false;
      location.href = `/r/${r.data.recipeId}`;
    } else if (r.ok && r.data.status === "submitted_for_review") {
      setDirty(false);
      setView({ ...view, submittedForReview: true });
      setMsg({ ok: true, text: "Sent to the owner for review. You can keep editing until they publish it." });
    } else if (r.status === 422) setProblems(r.data.problems ?? []);
    else setMsg({ ok: false, text: r.data.error ?? "Couldn't publish." });
  };

  const discard = async () => {
    if (!confirm("Discard this draft? The originals are kept, but it won't be published.")) return;
    setBusy("discard");
    const r = await call(`/api/submissions/${view.id}/discard`, "POST");
    setBusy(null);
    if (r.ok) {
      dirtyRef.current = false;
      location.href = "/admin";
    } else setMsg({ ok: false, text: r.data.error ?? "Couldn't discard." });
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

  const openCount = draft ? openFlagCount(draft) : 0;
  const shoppingOpen = draft ? Object.entries(draft.flags).filter(([k, f]) => k.endsWith(".shopping") && openFlag(f)).length : 0;

  return (
    <div className="review">
      <section className="panel sources" aria-label="Originals">
        <div className="panel-head">
          <h2>Original</h2>
          <p>
            Added by {view.submitterName} · {new Date(view.createdAt).toLocaleString()}
          </p>
        </div>
        {view.media.map((m, i) => (
          <a key={m.id} href={`/media/${m.id}`} target="_blank" rel="noopener">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/media/${m.id}`} width={m.width} height={m.height} alt={`Original photo ${i + 1}`} />
          </a>
        ))}
        {view.inputs.text ? (
          <>
            <h3 className="label">Pasted text</h3>
            <pre data-testid="source-text">{view.inputs.text}</pre>
          </>
        ) : null}
        {view.inputs.url ? (
          <>
            <h3 className="label">Link</h3>
            <p className="summary" style={{ marginTop: 0 }}>
              <a href={view.inputs.fetchedUrl ?? view.inputs.url} target="_blank" rel="noopener noreferrer">
                {view.inputs.fetchedTitle || view.inputs.url}
              </a>
              {view.inputs.pageSnapshot ? (
                <>
                  {" · "}
                  <a href={`/api/submissions/${view.id}/page`} target="_blank" rel="noopener">
                    saved copy
                  </a>
                </>
              ) : null}
            </p>
            {view.inputs.fetchError ? <p className="status err">{view.inputs.fetchError}</p> : null}
          </>
        ) : null}
      </section>

      <section className="editor" aria-label="Recipe draft">
        {!open ? (
          <p className="notice">
            {view.status === "Approved" && view.publishedRecipeId ? (
              <>
                Published. <a href={`/r/${view.publishedRecipeId}`}>View the recipe</a>.
              </>
            ) : (
              <>This submission was {view.status.toLowerCase()}. The originals are kept.</>
            )}
          </p>
        ) : null}

        {reading(view) ? (
          <div className="panel" role="status">
            <span className="spinner" />
            Reading the recipe… this usually takes under a minute. You can leave this page and come back.
          </div>
        ) : null}

        {!reading(view) && ex?.status === "failed" ? (
          <div className="notice err" role="alert">
            {ex.error ?? "The AI couldn't read this."} {open ? "Fill in the recipe below, or try reading it again." : null}
          </div>
        ) : null}
        {!reading(view) && ex?.status === "done" && ex.error ? <div className="notice warn">{ex.error} Check the originals before publishing.</div> : null}

        {draft && !reading(view) ? (
          <>
            {draft.unreadable.length ? (
              <div className="notice warn" data-testid="unreadable">
                <h3>Couldn&apos;t read</h3>
                <ul>
                  {draft.unreadable.map((u, i) => (
                    <li key={i}>
                      {u.where}: “{u.text}”
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {draft.missingOther.length ? (
              <div className="notice warn">
                <h3>Not in source — fill in or leave blank</h3>
                <ul>
                  {draft.missingOther.map((m, i) => (
                    <li key={i}>{m.label}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {ex?.status === "done" ? (
              <div className="legend" aria-label="Highlight legend">
                <span className="l-guess">AI&apos;s guess</span>
                <span className="l-unsure">Hard to read</span>
                <span className="l-missing">Not in source</span>
                <strong data-testid="open-flags">{openCount ? `${openCount} to check` : "All checked"}</strong>
                {shoppingOpen ? (
                  <button type="button" className="linkbtn" onClick={markShoppingChecked}>
                    Mark all shopping lines checked
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "edit"} onClick={() => setTab("edit")}>
                Edit
              </button>
              <button type="button" role="tab" aria-selected={tab === "preview"} onClick={() => setTab("preview")}>
                Preview
              </button>
            </div>

            {tab === "edit" ? (
              <fieldset disabled={!open} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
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
              <DraftPreview recipe={draft.recipe} vocab={vocab} originals={view.media} />
            )}

            {open ? (
              <div className="stickybar">
                {problems.length ? (
                  <ul className="problems" role="alert" style={{ flexBasis: "100%" }}>
                    {problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                ) : null}
                <button className="primary" type="button" onClick={publish} disabled={!!busy}>
                  {busy === "publish" ? "Publishing…" : owner || !view.submittedForReview ? "Publish" : "Send to owner"}
                </button>
                <button className="secondary" type="button" onClick={save} disabled={!!busy || !dirty}>
                  {busy === "save" ? "Saving…" : dirty ? "Save draft" : "Saved"}
                </button>
                <button className="secondary" type="button" onClick={reread} disabled={!!busy}>
                  Read again
                </button>
                <button className="secondary danger" type="button" onClick={discard} disabled={!!busy}>
                  Discard
                </button>
                {view.submittedForReview ? <span className="tag">Waiting for owner</span> : null}
                {openCount ? <span className="status">{openCount} highlighted field{openCount > 1 ? "s" : ""} not checked yet</span> : null}
                {msg ? <span className={`status ${msg.ok ? "ok" : "err"}`}>{msg.text}</span> : null}
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  );
}

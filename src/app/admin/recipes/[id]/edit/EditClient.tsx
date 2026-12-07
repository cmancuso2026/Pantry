"use client";

import { useEffect, useRef, useState } from "react";
import { DraftEditor, type EditorVocab } from "@/components/admin/DraftEditor";
import { DraftPreview } from "@/components/admin/DraftPreview";
import type { Draft, DraftRecipe } from "@/lib/recipe/draft";

export function EditClient({ id, status, initial, vocab, media }: { id: string; status: string; initial: DraftRecipe; vocab: EditorVocab; media: { id: string; width: number; height: number }[] }) {
  const [draft, setDraft] = useState<Draft>({ recipe: initial, flags: {}, missingOther: [], groupingInferred: false, unreadable: [] });
  const [reason, setReason] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, []);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    setProblems([]);
    const res = await fetch(`/api/recipes/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ recipe: draft.recipe, reason: reason || undefined }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) {
      setDirty(false);
      setReason("");
      setMsg({ ok: true, text: data.changed ? "Saved as a new version." : "No changes to save." });
    } else if (res.status === 422) setProblems(data.problems ?? []);
    else setMsg({ ok: false, text: data.error ?? "Couldn't save." });
  };

  return (
    <div className="review">
      <section className="panel sources" aria-label="Originals">
        <div className="panel-head">
          <h2>Original</h2>
          <p>
            <a href={`/admin/recipes/${id}/history`}>History</a>
            {status === "Published" ? (
              <>
                {" · "}
                <a href={`/r/${id}`}>View recipe</a>
              </>
            ) : null}
          </p>
        </div>
        {media.length ? (
          media.map((m, i) => (
            <a key={m.id} href={`/media/${m.id}`} target="_blank" rel="noopener">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/media/${m.id}`} width={m.width} height={m.height} alt={`Original photo ${i + 1}`} />
            </a>
          ))
        ) : (
          <p className="empty">No original photos for this recipe.</p>
        )}
      </section>
      <section className="editor" aria-label="Edit recipe">
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "edit"} onClick={() => setTab("edit")}>
            Edit
          </button>
          <button type="button" role="tab" aria-selected={tab === "preview"} onClick={() => setTab("preview")}>
            Preview
          </button>
        </div>
        {tab === "edit" ? (
          <DraftEditor
            draft={draft}
            vocab={vocab}
            flags={false}
            onChange={(d) => {
              setDraft(d);
              setDirty(true);
              setProblems([]);
            }}
          />
        ) : (
          <DraftPreview recipe={draft.recipe} vocab={vocab} originals={media} />
        )}
        <div className="stickybar">
          {problems.length ? (
            <ul className="problems" role="alert" style={{ flexBasis: "100%" }}>
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          <input className="txt" style={{ flex: "1 1 220px", width: "auto" }} aria-label="What changed (optional)" placeholder="What changed? (optional)" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          <button className="primary" type="button" onClick={save} disabled={busy || !dirty}>
            {busy ? "Saving…" : "Save changes"}
          </button>
          {msg ? <span className={`status ${msg.ok ? "ok" : "err"}`}>{msg.text}</span> : null}
        </div>
      </section>
    </div>
  );
}

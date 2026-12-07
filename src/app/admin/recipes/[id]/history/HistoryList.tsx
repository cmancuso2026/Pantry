"use client";

import { useState } from "react";
import type { EditorVocab } from "@/components/admin/DraftEditor";
import { DraftPreview } from "@/components/admin/DraftPreview";
import type { DraftRecipe } from "@/lib/recipe/draft";

interface Item {
  id: string;
  createdAt: string;
  reason: string | null;
  author: string;
  changes: string[];
  recipe: DraftRecipe;
}

export function HistoryList({ recipeId, items, canRestore, vocab }: { recipeId: string; items: Item[]; canRestore: boolean; vocab: EditorVocab }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showing, setShowing] = useState<string | null>(null);

  const restore = async (it: Item) => {
    if (!confirm(`Restore the version from ${new Date(it.createdAt).toLocaleString()}? The current version stays in history.`)) return;
    setBusy(it.id);
    setErr(null);
    const res = await fetch(`/api/recipes/${recipeId}/restore`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revisionId: it.id }) });
    if (res.ok) location.reload();
    else {
      setBusy(null);
      setErr((await res.json().catch(() => ({}))).error ?? "Couldn't restore.");
    }
  };

  return (
    <>
      {err ? <p className="status err">{err}</p> : null}
      <ul className="admin-list">
        {items.map((it, i) => (
          <li key={it.id} data-revision={it.id} style={{ display: "grid" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
              <div>
                <span className="t">{it.reason || "Changed"}</span>
                <small>
                  {new Date(it.createdAt).toLocaleString()} · {it.author}
                  {i === 0 ? " · current" : ""}
                </small>
              </div>
              <div className="actions">
                <button type="button" className="secondary" onClick={() => setShowing(showing === it.id ? null : it.id)}>
                  {showing === it.id ? "Hide" : "View"}
                </button>
                {canRestore && i > 0 ? (
                  <button type="button" className="secondary" disabled={!!busy} onClick={() => restore(it)}>
                    {busy === it.id ? "Restoring…" : "Restore this version"}
                  </button>
                ) : null}
              </div>
            </div>
            <ul className="diff">
              {it.changes.length ? it.changes.map((c, j) => <li key={j}>{c}</li>) : <li>No content changes</li>}
            </ul>
            {showing === it.id ? <DraftPreview recipe={it.recipe} vocab={vocab} /> : null}
          </li>
        ))}
      </ul>
    </>
  );
}

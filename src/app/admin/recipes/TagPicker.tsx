"use client";

import { useState } from "react";

export function TagPicker({ id, title, tags, initial }: { id: string; title: string; tags: { id: string; label: string }[]; initial: string[] }) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  if (!tags.length) return null;
  const toggle = async (tagId: string) => {
    const prev = value;
    const next = value.includes(tagId) ? value.filter((t) => t !== tagId) : [...value, tagId];
    setValue(next);
    setBusy(true);
    const res = await fetch(`/api/recipes/${id}/tags`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tagIds: next }) });
    setBusy(false);
    if (!res.ok) {
      setValue(prev);
      alert((await res.json().catch(() => ({}))).error ?? "Couldn't change tags.");
    }
  };
  return (
    <details className="tagpick">
      <summary className="secondary" aria-label={`Tags for ${title}`}>
        Tags{value.length ? ` (${value.length})` : ""}
      </summary>
      <div className="menu">
        {tags.map((t) => (
          <label key={t.id} className="check">
            <input type="checkbox" disabled={busy} checked={value.includes(t.id)} onChange={() => toggle(t.id)} /> {t.label}
          </label>
        ))}
      </div>
    </details>
  );
}

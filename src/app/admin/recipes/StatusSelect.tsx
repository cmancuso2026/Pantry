"use client";

import { useState } from "react";

const LABELS = { Published: "Published", Draft: "Hidden (draft)", Archived: "Archived" } as const;

export function StatusSelect({ id, status }: { id: string; status: keyof typeof LABELS }) {
  const [value, setValue] = useState(status);
  const [busy, setBusy] = useState(false);
  return (
    <select
      className="txt"
      style={{ width: "auto" }}
      aria-label="Status"
      value={value}
      disabled={busy}
      onChange={async (e) => {
        const next = e.target.value as keyof typeof LABELS;
        setBusy(true);
        const res = await fetch(`/api/recipes/${id}/status`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: next }) });
        setBusy(false);
        if (res.ok) setValue(next);
        else alert((await res.json().catch(() => ({}))).error ?? "Couldn't change status.");
      }}
    >
      {Object.entries(LABELS).map(([k, l]) => (
        <option key={k} value={k}>
          {l}
        </option>
      ))}
    </select>
  );
}

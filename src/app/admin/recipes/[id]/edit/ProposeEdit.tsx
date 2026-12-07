"use client";

import { useState } from "react";

/** Editors propose edits to recipes they didn't add; the Owner reviews them. */
export function ProposeEdit({ id, title }: { id: string; title: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Propose an edit to {title}</h2>
        <p>You can edit recipes you added. For this one, your changes go to Cole for review.</p>
      </div>
      <button
        className="primary"
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const res = await fetch(`/api/recipes/${id}/propose`, { method: "POST" });
          const body = await res.json().catch(() => ({}));
          if (res.ok) location.href = `/admin/review/${body.id}`;
          else {
            setErr(body.error ?? "Couldn't start.");
            setBusy(false);
          }
        }}
      >
        Start an edit proposal
      </button>
      {err ? <p className="status err">{err}</p> : null}
    </section>
  );
}

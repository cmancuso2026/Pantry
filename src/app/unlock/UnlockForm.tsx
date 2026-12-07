"use client";

import { useState } from "react";

export function UnlockForm() {
  const [key, setKey] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr(null);
        const res = await fetch("/api/unlock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
        if (res.ok) location.href = "/shopping";
        else {
          setErr((await res.json().catch(() => ({}))).error ?? "Couldn't sign in.");
          setBusy(false);
        }
      }}
    >
      <input className="txt" type="password" autoComplete="current-password" aria-label="Owner key" value={key} onChange={(e) => setKey(e.target.value)} autoFocus />
      <button className="primary" type="submit" disabled={busy || !key}>
        Sign in
      </button>
      {err ? <p className="status err">{err}</p> : null}
    </form>
  );
}

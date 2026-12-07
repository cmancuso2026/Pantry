"use client";

import { useState } from "react";

/** The emailed link lands here; signing in needs a click (a POST), so link scanners can't use up the token. */
export function ConfirmButton({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const res = await fetch("/api/auth/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
        if (res.ok) location.href = "/admin";
        else {
          setErr((await res.json().catch(() => ({}))).error ?? "Couldn't sign in.");
          setBusy(false);
        }
      }}
    >
      <button className="primary" type="submit" disabled={busy}>
        Sign in
      </button>
      {err ? (
        <p className="status err">
          {err} <a href="/signin">Request a new link</a>
        </p>
      ) : null}
    </form>
  );
}

"use client";

import { useState } from "react";

export function SignInForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [err, setErr] = useState<string | null>(null);
  if (state === "sent")
    return (
      <p className="status ok" role="status">
        If {email} has access, a sign-in link is on its way. It works once and expires in 15 minutes.
      </p>
    );
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setState("busy");
        setErr(null);
        const res = await fetch("/api/auth/request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
        if (res.ok) setState("sent");
        else {
          setErr((await res.json().catch(() => ({}))).error ?? "Something went wrong.");
          setState("idle");
        }
      }}
    >
      <input className="txt" type="email" autoComplete="email" aria-label="Email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required />
      <button className="primary" type="submit" disabled={state === "busy" || !email}>
        Email me a link
      </button>
      {err ? <p className="status err">{err}</p> : null}
    </form>
  );
}

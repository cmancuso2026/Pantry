"use client";

import { useState } from "react";

export function PasswordForm() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr(null);
        const res = await fetch("/api/auth/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
        if (res.ok) {
          location.href = "/admin";
          return;
        }
        setErr((await res.json().catch(() => ({}))).error ?? "Something went wrong.");
        setPassword("");
        setBusy(false);
      }}
    >
      <input className="txt" type="text" name="username" autoComplete="username" aria-label="Username" placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required />
      <input className="txt" type="password" name="password" autoComplete="current-password" aria-label="Password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      <button className="primary" type="submit" disabled={busy || !username || !password}>
        Sign in
      </button>
      {err ? (
        <p className="status err" role="alert">
          {err}
        </p>
      ) : null}
    </form>
  );
}

"use client";

import { useState } from "react";

interface U {
  id: string;
  email: string;
  name: string | null;
  role: "Owner" | "Editor";
  disabled: boolean;
  lastLoginAt: string | null;
}

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: res.ok, data: await res.json().catch(() => ({})) };
}

export function UsersClient({ initialUsers, initialDirect }: { initialUsers: U[]; initialDirect: boolean }) {
  const [users, setUsers] = useState(initialUsers);
  const [direct, setDirect] = useState(initialDirect);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const r = await send("/api/admin/users", "POST", { email, name: name || null });
    setBusy(false);
    if (r.ok) {
      setUsers(r.data.users);
      setMsg({ ok: true, text: r.data.sent ? `Invite emailed to ${email}.` : `Added ${email}, but the email wasn't sent (too many links recently). They can request one from the sign-in page.` });
      setEmail("");
      setName("");
    } else setMsg({ ok: false, text: r.data.error ?? "Couldn't invite." });
  };

  const toggle = async (u: U) => {
    if (!u.disabled && !confirm(`Remove ${u.name || u.email}? They'll be signed out. Their recipes stay.`)) return;
    const r = await send("/api/admin/users", "PATCH", { id: u.id, disabled: !u.disabled });
    if (r.ok) setUsers(r.data.users);
    else setMsg({ ok: false, text: r.data.error ?? "Couldn't update." });
  };

  const setPublish = async (v: boolean) => {
    setDirect(v);
    const r = await send("/api/admin/settings", "PUT", { editorsPublishDirectly: v });
    if (!r.ok) {
      setDirect(!v);
      setMsg({ ok: false, text: r.data.error ?? "Couldn't save the setting." });
    }
  };

  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>Editors</h2>
          <p>Editors can add recipes and edit the ones they added. They sign in with an emailed link.</p>
        </div>
        <form className="row" onSubmit={invite} style={{ flexWrap: "wrap", gap: 8 }}>
          <input className="txt" style={{ flex: "2 1 220px", width: "auto" }} type="email" required placeholder="Email" aria-label="Editor email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className="txt" style={{ flex: "1 1 140px", width: "auto" }} placeholder="Name (optional)" aria-label="Editor name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          <button className="primary" type="submit" disabled={busy || !email}>
            {busy ? "Inviting…" : "Invite"}
          </button>
        </form>
        {msg ? <p className={`status ${msg.ok ? "ok" : "err"}`}>{msg.text}</p> : null}
        <ul className="admin-list" style={{ marginTop: 14 }}>
          {users.map((u) => (
            <li key={u.id} data-user={u.email}>
              <div>
                <span className="t">{u.name || u.email}</span>
                <small>
                  {u.name ? `${u.email} · ` : ""}
                  {u.lastLoginAt ? `last signed in ${new Date(u.lastLoginAt).toLocaleDateString()}` : "hasn't signed in yet"}
                </small>
              </div>
              <div className="actions">
                <span className={`tag${u.disabled ? " muted" : u.role === "Owner" ? "" : " ok"}`}>{u.disabled ? "Removed" : u.role}</span>
                {u.role !== "Owner" ? (
                  <button type="button" className="secondary" onClick={() => toggle(u)}>
                    {u.disabled ? "Restore access" : "Remove"}
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Publishing</h2>
        </div>
        <label className="check">
          <input type="checkbox" checked={direct} onChange={(e) => setPublish(e.target.checked)} />
          <span>Editors publish directly. When off, an Editor&apos;s recipe waits in Drafts until you publish it.</span>
        </label>
      </section>
    </>
  );
}

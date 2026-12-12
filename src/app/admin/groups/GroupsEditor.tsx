"use client";

import { useState } from "react";
import type { ShopGroup } from "@/server/shop-groups";

type Section = { id: string; label: string };

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(r.error ?? "That didn't save. Try again.");
  return r;
}

/** "salt, pepper and paprika" → three names; one name is kept as typed. */
const splitNames = (t: string) => (t.includes(",") || /\band\b/i.test(t) ? t.split(/,|\band\b/i) : [t]).map((s) => s.trim()).filter(Boolean);

function GroupCard({ group, sections, onChange, onDelete }: { group: ShopGroup; sections: Section[]; onChange: (g: ShopGroup) => void; onDelete: () => void }) {
  const [add, setAdd] = useState("");
  const [name, setName] = useState(group.name);
  const [status, setStatus] = useState<string | null>(null);
  const save = async (body: { name?: string; items?: { name: string; section?: string }[] }) => {
    try {
      const r = await api(`/api/admin/groups/${group.id}`, "PATCH", body);
      onChange(r.group);
      setStatus(null);
    } catch (e) {
      setStatus((e as Error).message);
    }
  };
  return (
    <section className="panel group-card" data-group={group.id}>
      <div className="panel-head">
        <input
          className="txt groupname"
          aria-label="Group name"
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name.trim() !== group.name && save({ name })}
        />
        <button
          type="button"
          className="secondary"
          onClick={() => {
            if (confirm(`Delete "${group.name}"?`)) onDelete();
          }}
        >
          Delete group
        </button>
      </div>
      {group.items.length ? (
        <ul className="admin-list groupitems">
          {group.items.map((i) => (
            <li key={i.name}>
              <span className="t">{i.name}</span>
              <div className="actions">
                <select
                  className="txt"
                  aria-label={`Section for ${i.name}`}
                  value={i.section}
                  onChange={(e) => save({ items: group.items.map((x) => (x.name === i.name ? { ...x, section: e.target.value } : x)) })}
                >
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <button type="button" className="sremove" aria-label={`Remove ${i.name}`} onClick={() => save({ items: group.items.filter((x) => x.name !== i.name) })}>
                  ×
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">No items yet.</p>
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const names = splitNames(add);
          if (!names.length) return;
          save({ items: [...group.items, ...names.map((n) => ({ name: n }))] });
          setAdd("");
        }}
      >
        <input className="txt" type="text" placeholder="Add items (e.g. salt, pepper, paprika)" aria-label={`Add items to ${group.name}`} value={add} onChange={(e) => setAdd(e.target.value)} />
        <button className="primary" type="submit">
          Add
        </button>
      </form>
      {status ? (
        <p className="status err" role="alert">
          {status}
        </p>
      ) : null}
    </section>
  );
}

export function GroupsEditor({ initial, sections }: { initial: ShopGroup[]; sections: Section[] }) {
  const [groups, setGroups] = useState(initial);
  const [name, setName] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>Shopping groups</h2>
          <p>Make a group like &quot;Seasonings&quot;, add items, then pick it on the shopping list like a recipe.</p>
        </div>
        <form
          className="row"
          id="newGroup"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            try {
              const r = await api("/api/admin/groups", "POST", { name });
              setGroups((g) => [...g, r.group]);
              setName("");
              setStatus(null);
            } catch (err) {
              setStatus((err as Error).message);
            }
          }}
        >
          <input className="txt" type="text" placeholder="New group name (e.g. Seasonings)" aria-label="New group name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          <button className="primary" type="submit">
            Create group
          </button>
        </form>
        {status ? (
          <p className="status err" role="alert">
            {status}
          </p>
        ) : null}
      </section>
      {groups.map((g) => (
        <GroupCard
          key={g.id}
          group={g}
          sections={sections}
          onChange={(next) => setGroups((all) => all.map((x) => (x.id === next.id ? next : x)))}
          onDelete={async () => {
            await api(`/api/admin/groups/${g.id}`, "DELETE").catch(() => null);
            setGroups((all) => all.filter((x) => x.id !== g.id));
          }}
        />
      ))}
    </>
  );
}

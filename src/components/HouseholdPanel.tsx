"use client";

import { useEffect, useState } from "react";
import type { Me } from "@/lib/types";
import { HOUSEHOLD_GROUPS, type HouseholdItem } from "@/lib/recipe/schema";
import { guessGroup } from "@/lib/shopping";

interface Props {
  me: Me | null;
  items: HouseholdItem[];
  onSaved: (items: HouseholdItem[]) => void;
}

type Status = { msg: string; kind?: "ok" | "err" } | null;

/** Owner-only editor for the items behind "Household restock" on the shopping list. */
export function HouseholdPanel({ me, items, onSaved }: Props) {
  const [draft, setDraft] = useState(items);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [newItem, setNewItem] = useState("");
  const [newGroup, setNewGroup] = useState("");

  useEffect(() => {
    if (!dirty) setDraft(items);
  }, [items, dirty]);

  if (!me?.owner) return null;

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setStatus({ msg: "Saving…" });
    try {
      const res = await fetch("/api/household", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: draft }) });
      const r = await res.json();
      if (!res.ok) throw new Error(r.error);
      onSaved(r.items);
      setDirty(false);
      setStatus({ msg: `Saved. ${r.items.length} item${r.items.length === 1 ? "" : "s"}.`, kind: "ok" });
    } catch (e) {
      setStatus({ msg: (e as Error).message || "Couldn't save.", kind: "err" });
    }
    setBusy(false);
  };

  return (
    <section className="panel" id="hhPanel">
      <div className="panel-head">
        <h2>Household items</h2>
      </div>
      <p className="summary">What &ldquo;Household restock&rdquo; adds to the shopping list.</p>
      <div className="remgroups" id="hhItems">
        {draft.length ? (
          HOUSEHOLD_GROUPS.map((g) => {
            const list = draft.map((it, i) => [it, i] as const).filter(([it]) => it.group === g);
            if (!list.length) return null;
            return (
              <div className="remgroup" key={g}>
                <h4>{g}</h4>
                <div className="chips">
                  {list.map(([it, i]) => (
                    <span className="chip" key={it.name}>
                      {it.name}
                      <button
                        type="button"
                        aria-label={`Remove ${it.name}`}
                        onClick={() => {
                          setDraft((l) => l.filter((_, j) => j !== i));
                          setDirty(true);
                        }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            );
          })
        ) : (
          <span className="status">No items yet. Add one below.</span>
        )}
      </div>
      <form
        className="row"
        id="hhAddForm"
        style={{ marginTop: 10 }}
        onSubmit={(e) => {
          e.preventDefault();
          const v = newItem.trim();
          if (!v) return;
          if (!draft.some((x) => x.name.toLowerCase() === v.toLowerCase())) {
            setDraft((l) => [...l, { name: v, group: (newGroup as HouseholdItem["group"]) || guessGroup(v) }]);
            setDirty(true);
          }
          setNewItem("");
          setNewGroup("");
        }}
      >
        <input className="txt" id="hhAdd" type="text" placeholder="Add an item (e.g. trash bags)" autoComplete="off" aria-label="New item" value={newItem} onChange={(e) => setNewItem(e.target.value)} />
        <select className="txt" id="hhGroup" aria-label="Category" value={newGroup} onChange={(e) => setNewGroup(e.target.value)}>
          <option value="">Auto category</option>
          {HOUSEHOLD_GROUPS.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <button className="pillbtn" type="submit">
          Add
        </button>
      </form>
      <div className="row" style={{ marginTop: 14, justifyContent: "flex-end" }}>
        <button className="primary" type="button" id="hhSave" disabled={busy || !dirty} onClick={save}>
          Save changes
        </button>
      </div>
      <p className={`status${status?.kind ? " " + status.kind : ""}`} id="hhStatus" role="status" style={{ marginTop: 10 }}>
        {status?.msg}
      </p>
    </section>
  );
}

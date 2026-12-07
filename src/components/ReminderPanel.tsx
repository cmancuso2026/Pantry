"use client";

import { useEffect, useState } from "react";
import type { Me } from "@/lib/types";
import { HOUSEHOLD_GROUPS, type HouseholdItem } from "@/lib/recipe/schema";
import { DOW, describeReminder, ordinal, type ReminderSettings } from "@/lib/reminder";
import { guessGroup } from "@/lib/shopping";
import { DestPicker } from "./DestPicker";

interface Props {
  me: Me | null;
  items: HouseholdItem[];
  reminder: ReminderSettings;
  onSaved: (items: HouseholdItem[], reminder: ReminderSettings) => void;
}

type Status = { msg: string; kind?: "ok" | "err" } | null;

/** Household items + restock reminder settings (legacy "Household reminder" panel). */
export function ReminderPanel({ me, items, reminder, onSaved }: Props) {
  const [draftItems, setDraftItems] = useState(items);
  const [draft, setDraft] = useState(reminder);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [newItem, setNewItem] = useState("");
  const [newGroup, setNewGroup] = useState("");

  useEffect(() => {
    if (!dirty) {
      setDraftItems(items);
      setDraft(reminder);
    }
  }, [items, reminder, dirty]);

  const edit = (patch: Partial<ReminderSettings>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  };

  const save = async () => {
    if (busy) return;
    if (!draftItems.length) {
      setStatus({ msg: "Add at least one item first.", kind: "err" });
      return;
    }
    setBusy(true);
    setStatus({ msg: "Saving…" });
    try {
      const res = await fetch("/api/household", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: draftItems, reminder: draft }),
      });
      const r = await res.json();
      if (!res.ok) throw new Error(r.error);
      onSaved(r.items, r.reminder);
      setDirty(false);
      setStatus({ msg: "Saved. " + describeReminder(r.reminder, r.items), kind: "ok" });
    } catch (e) {
      setStatus({ msg: (e as Error).message || "Couldn't save.", kind: "err" });
    }
    setBusy(false);
  };

  const test = async () => {
    if (busy) return;
    if (dirty) {
      setStatus({ msg: "Save your changes first so the test uses them.", kind: "err" });
      return;
    }
    setBusy(true);
    setStatus({ msg: "Sending a test…" });
    try {
      const res = await fetch("/api/reminder/test", { method: "POST" });
      const r = await res.json();
      if (r.ok && r.sent) setStatus({ msg: `Test sent to ${reminder.destinationName ?? "Your Slack DM"}.`, kind: "ok" });
      else if (r.ok) setStatus({ msg: `${r.reason}\n\n${r.preview?.text ?? ""}`, kind: "ok" });
      else throw new Error(r.error);
    } catch (e) {
      setStatus({ msg: (e as Error).message || "Slack didn't answer.", kind: "err" });
    }
    setBusy(false);
  };

  const owner = !!me?.owner;
  const canSlack = !!me?.slackConfigured;

  return (
    <section className="panel" id="remPanel">
      <div className="panel-head">
        <h2>Household reminder</h2>
        <span className={`onoff${reminder.enabled ? " on" : ""}`} id="remOnOff">
          {reminder.enabled ? "On" : "Off"}
        </span>
      </div>
      <p className="summary" id="remSummary">
        {owner ? (reminder.enabled ? "Sends " : "Paused: ") + describeReminder(reminder, items) : null}
        {!owner ? (
          <>
            {describeReminder(reminder, items)} <a href="/unlock">Sign in</a> to change it.
          </>
        ) : null}
      </p>
      {owner ? (
        <div id="remForm">
          <div className="field" style={{ marginBottom: 14 }}>
            <span className="flabel">Items to remind you about</span>
            <div className="remgroups" id="remItems">
              {draftItems.length ? (
                HOUSEHOLD_GROUPS.map((g) => {
                  const list = draftItems.map((it, i) => [it, i] as const).filter(([it]) => it.group === g);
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
                                setDraftItems((l) => l.filter((_, j) => j !== i));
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
              id="remAddForm"
              style={{ marginTop: 6 }}
              onSubmit={(e) => {
                e.preventDefault();
                const v = newItem.trim();
                if (!v) return;
                if (!draftItems.some((x) => x.name.toLowerCase() === v.toLowerCase())) {
                  setDraftItems((l) => [...l, { name: v, group: (newGroup as HouseholdItem["group"]) || guessGroup(v) }]);
                  setDirty(true);
                }
                setNewItem("");
                setNewGroup("");
              }}
            >
              <input className="txt" id="remAdd" type="text" placeholder="Add an item (e.g. trash bags)" autoComplete="off" aria-label="New item" value={newItem} onChange={(e) => setNewItem(e.target.value)} />
              <select className="txt" id="remGroup" aria-label="Category" value={newGroup} onChange={(e) => setNewGroup(e.target.value)}>
                <option value="">Auto category</option>
                {HOUSEHOLD_GROUPS.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
              <button className="pillbtn" type="submit">
                Add
              </button>
            </form>
          </div>
          <div className="formgrid">
            <div className="field">
              <label htmlFor="remRepeat">Repeat</label>
              <select className="txt" id="remRepeat" value={draft.repeat} onChange={(e) => edit({ repeat: e.target.value as ReminderSettings["repeat"], day: 1 })}>
                <option value="monthly">Every month</option>
                <option value="weekly">Every week</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="remDay">On</label>
              <select className="txt" id="remDay" value={String(draft.day)} onChange={(e) => edit({ day: Number(e.target.value) })}>
                {draft.repeat === "weekly"
                  ? DOW.map((d, i) => (
                      <option key={d} value={i}>
                        {d}
                      </option>
                    ))
                  : Array.from({ length: 28 }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {ordinal(i + 1)}
                      </option>
                    ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="remTime">Around</label>
              <input className="txt" id="remTime" type="time" value={draft.time} onChange={(e) => edit({ time: e.target.value || "09:00" })} />
            </div>
          </div>
          {canSlack ? (
            <div className="field" style={{ marginTop: 14 }}>
              <span className="flabel">Send to (Slack)</span>
              <DestPicker dest={{ id: draft.destinationId, name: draft.destinationName ?? "Your Slack DM" }} onPick={(d) => edit({ destinationId: d.id, destinationName: d.id ? d.name : null })} />
            </div>
          ) : null}
          <div className="row" style={{ marginTop: 14, justifyContent: "space-between" }}>
            <label className="check">
              <input type="checkbox" id="remEnabled" checked={draft.enabled} onChange={(e) => edit({ enabled: e.target.checked })} /> Reminder on
            </label>
            <div className="row">
              {canSlack ? (
                <button className="pillbtn" type="button" id="remTest" disabled={busy} onClick={test}>
                  Send a test now
                </button>
              ) : null}
              <button className="primary" type="button" id="remSave" disabled={busy} onClick={save}>
                Save changes
              </button>
            </div>
          </div>
          <p className={`status${status?.kind ? " " + status.kind : ""}`} id="remStatus" role="status" style={{ marginTop: 10, whiteSpace: "pre-wrap" }}>
            {status?.msg}
          </p>
        </div>
      ) : null}
    </section>
  );
}

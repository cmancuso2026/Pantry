"use client";

import { useState } from "react";
import { OWNER_DM_LABEL } from "@/lib/slack-labels";

export interface Dest {
  id: string | null; // null = the owner's DM (SLACK_OWNER_DM_ID)
  name: string;
}

const SELF: Dest = { id: null, name: OWNER_DM_LABEL };

/** Slack destination picker (your DM or a channel), ported from the legacy page. */
export function DestPicker({ dest, onPick }: { dest: Dest; onPick: (d: Dest) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Dest[]>([]);
  const [status, setStatus] = useState<{ msg: string; err?: boolean } | null>(null);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    const words = q.trim().replace(/^#/, "").split(/\s+/).filter(Boolean);
    if (!words.length) return;
    setStatus({ msg: "Searching…" });
    try {
      const res = await fetch(`/api/slack/channels?q=${encodeURIComponent(words.join(" "))}`);
      const r = await res.json();
      if (!res.ok) throw new Error(r.error);
      setFound(r.channels);
      setStatus({ msg: r.channels.length ? "Tap a channel to use it." : `No channels match "${words.join(" ")}".` });
    } catch (err) {
      setStatus({ msg: (err as Error).message || "Slack didn't answer.", err: true });
    }
  };

  return (
    <div className="dest">
      <div className="dest-now">
        <span>
          To: <strong>{dest.name}</strong>
        </span>
        <button type="button" className="linkbtn" onClick={() => setOpen((o) => !o)}>
          Change
        </button>
      </div>
      {open ? (
        <div className="dest-pick">
          <form className="row" onSubmit={search}>
            <input className="txt" type="text" placeholder="Search Slack channels" aria-label="Search Slack channels" autoComplete="off" autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
            <button className="pillbtn" type="submit">
              Search
            </button>
          </form>
          <ul className="dest-results">
            {[SELF, ...found].map((d) => (
              <li key={d.id ?? "self"}>
                <button
                  type="button"
                  onClick={() => {
                    onPick(d);
                    setOpen(false);
                  }}
                >
                  {d.name}
                  {d.id === null ? <small>just you</small> : null}
                </button>
              </li>
            ))}
          </ul>
          <p className={`status${status?.err ? " err" : ""}`}>{status?.msg}</p>
        </div>
      ) : null}
    </div>
  );
}

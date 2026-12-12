"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(r.error ?? "That didn't work. Try again.");
  return r;
}

/** Corrects an item's plain name / category / detail. Remembered for every future receipt. */
export function ItemEdit({
  keys,
  name,
  category,
  detail,
  categories,
  label = "Fix",
  startOpen = false,
  onDone,
}: {
  keys: string[];
  name: string;
  category: string | null;
  detail: string | null;
  categories: readonly string[];
  label?: string;
  /** Show the form straight away (the caller has its own "Fix" button). */
  startOpen?: boolean;
  /** Called after Save or Cancel. */
  onDone?: () => void;
}) {
  const router = useRouter();
  const [open, setOpenState] = useState(startOpen);
  const setOpen = (o: boolean) => {
    setOpenState(o);
    if (!o) onDone?.();
  };
  const [v, setV] = useState({ name, category: category ?? "Other", detail: detail ?? "" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <button type="button" className="linkbtn" onClick={() => setOpen(true)} aria-label={`${label} ${name}`}>
        {label}
      </button>
    );
  return (
    <form
      className="itemedit"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await call("/api/receipts/items", "PATCH", { keys, ...v });
          setOpen(false);
          setErr(null);
          router.refresh();
        } catch (x) {
          setErr((x as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        <span className="sublabel">Name</span>
        <input className="txt" value={v.name} maxLength={80} required onChange={(e) => setV({ ...v, name: e.target.value })} />
      </label>
      <label>
        <span className="sublabel">Category</span>
        <select className="txt" value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <label>
        <span className="sublabel">Detail</span>
        <input className="txt" value={v.detail} maxLength={40} required placeholder="e.g. Chicken" onChange={(e) => setV({ ...v, detail: e.target.value })} />
      </label>
      <div className="row">
        <button className="primary" disabled={busy}>
          Save
        </button>
        <button type="button" className="secondary" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {err ? <p className="problems">{err}</p> : null}
    </form>
  );
}

/** Puts an item on the shared shopping list. */
export function AddToList({ name, section }: { name: string; section: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "err">("idle");
  return (
    <button
      type="button"
      className="secondary small"
      disabled={state === "busy" || state === "done"}
      onClick={async () => {
        setState("busy");
        try {
          await call("/api/list", "PATCH", { ops: [{ op: "addItems", items: [{ name, section }] }] });
          setState("done");
        } catch {
          setState("err");
        }
      }}
    >
      {state === "done" ? "On the list ✓" : state === "err" ? "Try again" : "+ Add to list"}
    </button>
  );
}

/** Gmail: check now / disconnect. */
export function GmailActions({ connected }: { connected: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!connected)
    return (
      <a className="primary" href="/api/gmail/connect">
        Connect Gmail
      </a>
    );
  return (
    <div className="row">
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setMsg(null);
          try {
            const { summary: s } = await call("/api/receipts/check", "POST");
            setMsg(s ? (s.imported ? `${s.imported} new receipt${s.imported === 1 ? "" : "s"}.` : "No new receipts.") + (s.failed ? ` ${s.failed} couldn't be read.` : "") : "Checked.");
            router.refresh();
          } catch (e) {
            setMsg((e as Error).message);
            router.refresh();
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? (
          <>
            <span className="spinner" />
            Checking…
          </>
        ) : (
          "Check now"
        )}
      </button>
      <button
        type="button"
        className="linkbtn"
        onClick={async () => {
          if (!confirm("Stop reading Gmail? Saved receipts stay.")) return;
          await call("/api/gmail/disconnect", "POST").catch((e) => setMsg((e as Error).message));
          router.refresh();
        }}
      >
        Disconnect
      </button>
      {msg ? (
        <p className="status" role="status">
          {msg}
        </p>
      ) : null}
    </div>
  );
}

export function DeleteReceipt({ id }: { id: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="secondary danger"
      onClick={async () => {
        if (!confirm("Remove this receipt from Pantry? It won't be read again.")) return;
        try {
          await call(`/api/receipts/${id}`, "DELETE");
          router.push("/admin/spending?tab=receipts");
          router.refresh();
        } catch (e) {
          alert((e as Error).message);
        }
      }}
    >
      Remove receipt
    </button>
  );
}

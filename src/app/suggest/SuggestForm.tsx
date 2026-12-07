"use client";

import { useState } from "react";
import { PhotoPicker, shrink, type Pick } from "@/components/PhotoPicker";

export function SuggestForm({ edit }: { edit: { id: string; title: string } | null }) {
  const [photos, setPhotos] = useState<Pick[]>([]);
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!name.trim()) return setErr("Add your name.");
    if (!edit && !photos.length && !text.trim() && !url.trim()) return setErr("Add a photo, some text, or a link.");
    setBusy(true);
    try {
      const fd = new FormData();
      for (const p of photos) {
        const blob = await shrink(p.file);
        fd.append("photos", blob, p.file.name.replace(/\.[^.]+$/, "") + (blob.type === "image/png" ? ".png" : ".jpg"));
      }
      fd.append("name", name);
      if (email.trim()) fd.append("email", email.trim());
      fd.append("website", website);
      if (text.trim()) fd.append("text", text);
      if (url.trim()) fd.append("url", url.trim());
      if (edit) fd.append("recipeId", edit.id);
      const res = await fetch("/api/suggest", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Couldn't send. Try again.");
      location.href = `/suggest/${body.id}`;
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form className="editor" onSubmit={submit}>
      <div className="formgrid">
        <div className="field">
          <label htmlFor="s-name">Your name</label>
          <input id="s-name" className="txt" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoComplete="name" />
        </div>
        <div className="field">
          <label htmlFor="s-email">Email (optional)</label>
          <input id="s-email" className="txt" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="email" placeholder="Tell me if it's added" />
        </div>
      </div>
      {/* Honeypot: hidden from people, filled in by bots. */}
      <div className="hp" aria-hidden="true">
        <label htmlFor="s-website">Website</label>
        <input id="s-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>
      {!edit ? (
        <>
          <PhotoPicker photos={photos} setPhotos={setPhotos} onError={setErr} />
          <div className="field">
            <label htmlFor="s-text">Paste or type a recipe</label>
            <textarea id="s-text" className="txt" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ingredients, steps, notes… exactly as you have them" maxLength={50000} />
          </div>
          <div className="field">
            <label htmlFor="s-url">Or a link</label>
            <input id="s-url" className="txt" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
          </div>
        </>
      ) : null}
      {err ? (
        <p className="status err" role="alert">
          {err}
        </p>
      ) : null}
      <div className="actions">
        <button className="primary" type="submit" disabled={busy}>
          {busy ? (
            <>
              <span className="spinner" />
              {edit ? "Opening…" : "Uploading…"}
            </>
          ) : edit ? (
            "Start editing"
          ) : (
            "Read this recipe"
          )}
        </button>
        <span className="status">Nothing is sent to Cole until you check it and press Send.</span>
      </div>
    </form>
  );
}

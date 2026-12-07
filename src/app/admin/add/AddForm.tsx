"use client";

import { useState } from "react";
import { PhotoPicker, shrink, type Pick } from "@/components/PhotoPicker";

const MAX_BYTES = 10 * 1024 * 1024;

export function AddForm() {
  const [photos, setPhotos] = useState<Pick[]>([]);
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!photos.length && !text.trim() && !url.trim()) return setErr("Add a photo, some text, or a link.");
    setBusy(true);
    try {
      const fd = new FormData();
      for (const p of photos) {
        const blob = await shrink(p.file);
        if (blob.size > MAX_BYTES) throw new Error(`“${p.file.name}” is over 10 MB even after resizing.`);
        fd.append("photos", blob, p.file.name.replace(/\.[^.]+$/, "") + (blob.type === "image/png" ? ".png" : ".jpg"));
      }
      if (text.trim()) fd.append("text", text);
      if (url.trim()) fd.append("url", url.trim());
      const res = await fetch("/api/submissions", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Upload failed. Try again.");
      location.href = `/admin/review/${body.id}`;
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <form className="editor" onSubmit={submit}>
      <PhotoPicker photos={photos} setPhotos={setPhotos} onError={setErr} />
      <div className="field">
        <label htmlFor="add-text">Paste or type a recipe</label>
        <textarea id="add-text" className="txt" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ingredients, steps, notes… exactly as you have them" maxLength={50000} />
      </div>
      <div className="field">
        <label htmlFor="add-url">Or a link</label>
        <input id="add-url" className="txt" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
      </div>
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
              Uploading…
            </>
          ) : (
            "Read this recipe"
          )}
        </button>
        <span className="status">Nothing is published until you review it.</span>
      </div>
    </form>
  );
}

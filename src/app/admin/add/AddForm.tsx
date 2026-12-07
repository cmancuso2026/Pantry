"use client";

import { useEffect, useRef, useState } from "react";

const MAX_PHOTOS = 10;
const MAX_EDGE = 2000;
const MAX_BYTES = 10 * 1024 * 1024;

interface Pick {
  key: string;
  file: File;
  url: string;
}

/**
 * Shrinks a photo to ≤2000px on its long edge, honouring EXIF rotation, before
 * upload. PNG stays PNG (screenshots); everything else becomes JPEG. If the
 * browser can't decode it (e.g. HEIC outside Safari), the original is sent and
 * the server tries.
 */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const png = file.type === "image/png";
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, png ? "image/png" : "image/jpeg", 0.88));
    return blob ?? file;
  } catch {
    return file;
  }
}

export function AddForm() {
  const [photos, setPhotos] = useState<Pick[]>([]);
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), [photos]);

  const add = (files: FileList | File[]) => {
    setErr(null);
    const imgs = [...files].filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    if (imgs.length < [...files].length) setErr("Only photos can be added here. Paste text or a link below.");
    setPhotos((cur) => {
      const room = MAX_PHOTOS - cur.length;
      if (imgs.length > room) setErr(`Up to ${MAX_PHOTOS} photos per recipe.`);
      return [...cur, ...imgs.slice(0, Math.max(0, room)).map((file) => ({ key: `${file.name}-${file.size}-${Math.random()}`, file, url: URL.createObjectURL(file) }))];
    });
  };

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
      <div className="field">
        <span className="flabel">Photos</span>
        <div
          className={`drop${over ? " over" : ""}`}
          role="button"
          tabIndex={0}
          onClick={() => input.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), input.current?.click())}
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            add(e.dataTransfer.files);
          }}
        >
          <strong>Take or choose photos</strong>
          <span>Recipe cards, cookbook pages, screenshots · up to {MAX_PHOTOS}</span>
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*,.heic,.heif"
          multiple
          hidden
          data-testid="photo-input"
          onChange={(e) => {
            if (e.target.files) add(e.target.files);
            e.target.value = "";
          }}
        />
        {photos.length ? (
          <div className="thumbs">
            {photos.map((p, i) => (
              <figure key={p.key}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={`Photo ${i + 1}`} />
                <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos((c) => c.filter((x) => x.key !== p.key))}>
                  ×
                </button>
              </figure>
            ))}
          </div>
        ) : null}
      </div>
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

"use client";

import { useEffect, useRef, useState } from "react";

export const MAX_PHOTOS = 10;
const MAX_EDGE = 2000;

export interface Pick {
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
export async function shrink(file: File): Promise<Blob> {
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

export function PhotoPicker({ photos, setPhotos, onError }: { photos: Pick[]; setPhotos: React.Dispatch<React.SetStateAction<Pick[]>>; onError: (e: string | null) => void }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(photos);
  latest.current = photos;
  useEffect(() => () => latest.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const add = (files: FileList | File[]) => {
    onError(null);
    const all = [...files];
    const imgs = all.filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    if (imgs.length < all.length) onError("Only photos can be added here. Paste text or a link below.");
    setPhotos((cur) => {
      const room = MAX_PHOTOS - cur.length;
      if (imgs.length > room) onError(`Up to ${MAX_PHOTOS} photos per recipe.`);
      return [...cur, ...imgs.slice(0, Math.max(0, room)).map((file) => ({ key: `${file.name}-${file.size}-${Math.random()}`, file, url: URL.createObjectURL(file) }))];
    });
  };

  return (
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
              <button
                type="button"
                aria-label={`Remove photo ${i + 1}`}
                onClick={() => {
                  URL.revokeObjectURL(p.url);
                  setPhotos((c) => c.filter((x) => x.key !== p.key));
                }}
              >
                ×
              </button>
            </figure>
          ))}
        </div>
      ) : null}
    </div>
  );
}

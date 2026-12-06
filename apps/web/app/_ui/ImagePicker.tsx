"use client";

import { useId, useState } from "react";

/** The longest side a page picture is kept at; enough for a sharp phone view and a desktop card. */
const MAX_SIDE = 1200;
const QUALITY = 0.85;

/**
 * Shrink a photo in the browser (and blur it, for a cover) so only the version the page shows is
 * ever uploaded. The result is WebP, or JPEG where the browser can't make WebP.
 */
async function prepare(file: File, blur: boolean): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  if (blur) {
    // Strong enough that the picture can't be read, drawn a little larger so the edges stay filled.
    const radius = Math.round(Math.max(w, h) / 24);
    ctx.filter = `blur(${radius}px)`;
    ctx.drawImage(bitmap, -radius, -radius, w + 2 * radius, h + 2 * radius);
  } else {
    ctx.drawImage(bitmap, 0, 0, w, h);
  }
  bitmap.close();
  const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, QUALITY));
  const webp = await encode("image/webp");
  const blob = webp?.type === "image/webp" ? webp : await encode("image/jpeg");
  if (!blob) throw new Error("encode failed");
  return blob;
}

type Props = {
  label: string; hint: string; value: string | null; onChange: (id: string | null) => void;
  /** Blur before upload: for an unlock's cover, so the public page never holds a clear copy. */
  blur?: boolean; testId?: string;
};

/** Choose, replace or remove a page picture (shop photo, unlock cover). */
export function ImagePicker({ label, hint, value, onChange, blur = false, testId }: Props) {
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const blob = await prepare(file, blur);
      const r = await fetch("/api/images", { method: "POST", headers: { "content-type": blob.type }, body: blob });
      const j = (await r.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!r.ok || !j.id) throw new Error(j.error ?? "That picture didn't upload. Try again.");
      onChange(j.id);
    } catch (e) {
      setError(e instanceof Error && e.message !== "encode failed" && e.message !== "no canvas" ? e.message : "That picture can't be read. Try a JPEG or PNG photo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="form-field image-picker" data-testid={testId}>
      <span id={`${inputId}-label`}>{label}</span>
      {value && <img src={`/api/images/${value}`} alt="" className="image-picker-preview" width={360} height={240} />}
      <div style={{ display: "flex", gap: 8 }}>
        <label className="btn second plain small" htmlFor={inputId} aria-disabled={busy}>
          {busy ? "Uploading…" : value ? "Change picture" : "Add a picture"}
        </label>
        <input id={inputId} type="file" accept="image/*" className="sr-only" disabled={busy}
          aria-labelledby={`${inputId}-label`} onChange={(e) => { void handleFile(e.target.files?.[0]); e.target.value = ""; }} />
        {value && !busy && <button type="button" className="btn second plain small" onClick={() => onChange(null)}>Remove picture</button>}
      </div>
      <span className="hint" style={{ textAlign: "left" }}>{hint}</span>
      {error && <div className="alert" role="alert">{error}</div>}
    </div>
  );
}

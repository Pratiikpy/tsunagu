"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const NAME_MAX = 40;
const BIO_MAX = 160;

/** Edit the display name and bio (PATCH /api/me), shown on the creator's public page. */
export function ProfileForm({ handle, name: initialName, bio: initialBio }: { handle: string; name: string; bio: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [bio, setBio] = useState(initialBio);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooLong = name.trim().length > NAME_MAX || bio.length > BIO_MAX;

  async function handleSave() {
    setBusy(true); setError(null);
    const r = await fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ displayName: name, bio }) }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!r?.ok) { setError(j.error ?? "That didn't save. Check your connection and try again."); return; }
    router.push("/home/settings");
    router.refresh();
  }

  return (
    <>
      <label className="form-field">
        <span>Name on your page</span>
        <input value={name} maxLength={NAME_MAX + 10} placeholder={handle} onChange={(e) => setName(e.target.value)} aria-describedby="name-hint" />
        <span id="name-hint" className="hint" style={{ textAlign: "left" }}>Leave it empty to show tsunagu/{handle}.</span>
      </label>
      <label className="form-field">
        <span>One line about you</span>
        <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} aria-describedby="bio-count" />
        <span id="bio-count" className={bio.length > BIO_MAX ? "hint error" : "hint"} style={{ textAlign: "left" }}>{bio.length} / {BIO_MAX}</span>
      </label>
      {error && <div className="alert" role="alert">{error}</div>}
      <button type="button" className="btn" disabled={busy || tooLong} onClick={() => void handleSave()}>{busy ? "Saving…" : "Save"}</button>
    </>
  );
}

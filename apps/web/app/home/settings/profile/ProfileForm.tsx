"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AVATARS, type Avatar } from "@tsunagu/core";
import { AVATAR_NAMES, avatarArt } from "../../../_ui/CreatorAvatar";
import { Svg } from "../../../_ui/Svg";

const NAME_MAX = 40;
const BIO_MAX = 160;

/** Edit the picture, display name and bio (PATCH /api/me), shown on the creator's public page. */
export function ProfileForm({ handle, name: initialName, bio: initialBio, avatar: initialAvatar }: { handle: string; name: string; bio: string; avatar: Avatar }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [bio, setBio] = useState(initialBio);
  const [avatar, setAvatar] = useState<Avatar>(initialAvatar);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooLong = name.trim().length > NAME_MAX || bio.length > BIO_MAX;

  async function handleSave() {
    setBusy(true); setError(null);
    const r = await fetch("/api/me", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ displayName: name, bio, avatar }) }).catch(() => null);
    const j = (await r?.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!r?.ok) { setError(j.error ?? "That didn't save. Check your connection and try again."); return; }
    router.push("/home/settings");
    router.refresh();
  }

  return (
    <>
      <fieldset className="avatar-pick">
        <legend>Your picture</legend>
        {AVATARS.map((a) => (
          <label key={a}>
            <input type="radio" name="avatar" value={a} checked={avatar === a} onChange={() => setAvatar(a)} />
            <Svg svg={avatarArt(a)} />
            {AVATAR_NAMES[a]}
          </label>
        ))}
      </fieldset>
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

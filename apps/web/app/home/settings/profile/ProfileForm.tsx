"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AVATARS, type Avatar } from "@tsunagu/core";
import { AVATAR_NAMES, avatarArt } from "../../../_ui/CreatorAvatar";
import { Svg } from "../../../_ui/Svg";
import { send } from "@/lib/send";

const NAME_MAX = 40;
const BIO_MAX = 160;

/** Edit the picture, display name and bio (PATCH /api/me), shown on the creator's public page. */
export function ProfileForm({ handle, name: initialName, bio: initialBio, avatar: initialAvatar, returnTo = "/home/settings" }: { handle: string; name: string; bio: string; avatar: Avatar; returnTo?: "/home" | "/home/settings" }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [bio, setBio] = useState(initialBio);
  const [avatar, setAvatar] = useState<Avatar>(initialAvatar);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameTooLong = name.trim().length > NAME_MAX;
  const tooLong = nameTooLong || bio.length > BIO_MAX;

  async function handleSave() {
    setBusy(true); setError(null);
    const r = await send("/api/me", { method: "PATCH", json: { displayName: name, bio, avatar }, fallback: "That didn't save. Try again." });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    router.push(`${returnTo}?saved=profile`);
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
        {/* Said beside the field, so a greyed-out Save always has its reason on screen (QA area B). */}
        <span id="name-hint" className={nameTooLong ? "hint error" : "hint"} style={{ textAlign: "left" }} data-testid="name-hint">
          {nameTooLong ? `Names can be up to ${NAME_MAX} characters; this one is ${name.trim().length}.` : `Leave it empty to show tsunagu/${handle}.`}
        </span>
      </label>
      <label className="form-field">
        <span>One line about you</span>
        {/* One line on the page, so one line here: a new line becomes a space as it is typed or pasted. */}
        <textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value.replace(/[ \t]*\r?\n[ \t]*/g, " "))} aria-describedby="bio-count" />
        <span id="bio-count" className={bio.length > BIO_MAX ? "hint error" : "hint"} style={{ textAlign: "left" }}>{bio.length} / {BIO_MAX}</span>
      </label>
      {error && <div className="alert" role="alert">{error}</div>}
      <button type="button" className="btn" disabled={busy || tooLong} onClick={() => void handleSave()}>{busy ? "Saving…" : "Save"}</button>
    </>
  );
}

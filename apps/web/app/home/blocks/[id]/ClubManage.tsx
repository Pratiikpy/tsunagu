"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { MemberRow, PostView } from "@/lib/club-posts";
import { send } from "@/lib/send";
import { ImagePicker } from "../../../_ui/ImagePicker";
import { LocalTime } from "../../../_ui/LocalTime";

const STATE: Record<string, string> = { active: "Member", renew_due: "Renewal open", grace: "Renewal overdue", lapsed: "Ended", cancelled: "Stopped" };

/**
 * A club's own tools for its creator (ADR-195): posts only members can read, and the list of who
 * her members are, since when and paid through when, so perks she gives by hand reach the right people.
 */
export function ClubManage({ blockId, posts, members }: { blockId: string; posts: PostView[]; members: MemberRow[] }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [imageId, setImageId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function publish() {
    setBusy(true); setError(null);
    const r = await send(`/api/clubs/${blockId}/posts`, { json: { body, imageId } });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setBody(""); setImageId(null);
    router.refresh();
  }
  async function remove(id: string) {
    setBusy(true); setError(null);
    const r = await send(`/api/clubs/${blockId}/posts/${id}`, { method: "DELETE" });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    router.refresh();
  }

  const current = members.filter((m) => m.state === "active" || m.state === "renew_due" || m.state === "grace" || m.state === "cancelled");
  return (
    <>
      <section className="card" aria-labelledby="club-posts-title" data-testid="club-posts-manage" style={{ gap: 10 }}>
        <strong id="club-posts-title">Members-only posts</strong>
        <span className="sub">Only members with a paid month running, and holders of this club&apos;s keepsake pass, can read these. Members are told when you post.</span>
        <span className="sub" data-testid="club-post-limit">Text and pictures only for now: files can&apos;t be attached to a post yet. To give members a file, add it as an Unlock.</span>
        <label className="form-field"><span>New post</span>
          <textarea rows={4} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="This month's sketch, a behind-the-scenes note…" data-testid="club-post-body" /></label>
        <ImagePicker label="Picture (optional)" hint="Shown with the post. Anyone a member shares its link with can open the picture." value={imageId} onChange={setImageId} testId="club-post-image" />
        <button type="button" className="btn" disabled={busy || !body.trim()} onClick={publish} data-testid="club-post-send">Post to members</button>
        {posts.length > 0 && (
          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
            {posts.map((p) => (
              <li key={p.id} className="builder-row" style={{ alignItems: "flex-start" }} data-testid="club-post">
                <span className="grow" style={{ display: "grid", gap: 4, minWidth: 0 }}>
                  <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{p.body.length > 200 ? `${p.body.slice(0, 200)}…` : p.body}</span>
                  <span className="sub"><LocalTime iso={p.at} style="date" />{p.imageId ? " · with a picture" : ""}</span>
                </span>
                <button type="button" className="btn second small" disabled={busy} onClick={() => remove(p.id)}>Remove</button>
              </li>
            ))}
          </ol>
        )}
        {error && <div className="alert" role="alert">{error}</div>}
      </section>
      <section className="card" aria-labelledby="club-members-title" data-testid="club-members" style={{ gap: 8 }}>
        <div className="kv"><strong id="club-members-title">Members</strong><span className="sub">{current.length} with perks now</span></div>
        {members.length === 0 ? <span className="sub">No one has joined yet. Share your club to find members.</span> : (
          <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
            {members.map((m, i) => (
              <li key={`${m.handle ?? m.name}-${i}`} className="builder-row" data-testid="club-member" data-state={m.state}>
                <span className="grow" style={{ display: "grid", gap: 2 }}>
                  <strong>{m.name}{m.handle && m.handle !== m.name ? <span className="sub"> · tsunagu/{m.handle}</span> : null}</strong>
                  <span className="sub">Since <LocalTime iso={m.since} style="date" /> · {m.months} month{m.months === 1 ? "" : "s"}{m.paidThrough && <> · paid through <LocalTime iso={m.paidThrough} style="date" /></>}</span>
                </span>
                <span className="stamp">{STATE[m.state] ?? m.state}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

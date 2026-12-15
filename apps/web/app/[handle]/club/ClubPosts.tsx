import type { PostAccess, PostView } from "@/lib/club-posts";
import { LocalTime } from "../../_ui/LocalTime";
import { PostFileButton } from "./PostFileButton";

/**
 * The club's members-only posts (ADR-195): the posts themselves for a member, the creator or a
 * proven pass holder; for anyone else, how many there are and what opens them. Nothing of a post's
 * text reaches a reader who may not read it.
 */
export function ClubPosts({ blockId, posts, access, count, creatorName }: { blockId: string; posts: PostView[]; access: PostAccess; count: number; creatorName: string }) {
  if (!access.read) {
    if (count === 0) return null;
    return (
      <section className="status-body club-posts locked" aria-label="Members-only posts" data-testid="club-posts-locked">
        <div className="card" style={{ gap: 6 }}>
          <strong>{count} members-only post{count === 1 ? "" : "s"}</strong>
          <span className="sub">{access.reason === "lapsed" ? "Your month has ended. Renew above to read them again." : `Join above to read what ${creatorName} posts for members.`}</span>
        </div>
      </section>
    );
  }
  return (
    <section className="status-body club-posts" aria-label="Members-only posts" data-testid="club-posts" style={{ gap: 10 }}>
      <h2 className="display" style={{ margin: 0, fontSize: 18 }}>For members <span lang="ja" className="sub" style={{ fontSize: 13 }}>会員限定</span></h2>
      {access.as === "pass" && access.until && <span className="sub">Open with your keepsake pass: posts up to <LocalTime iso={access.until.toISOString()} style="date" />.</span>}
      {posts.length === 0 ? <p className="sub" style={{ margin: 0 }}>{access.as === "creator" ? "You haven't posted yet. Post from your club's editor." : `${creatorName} hasn't posted yet. You'll be told when ${creatorName} does.`}</p> : (
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
          {posts.map((p) => (
            <li key={p.id} className="card" style={{ gap: 8 }} data-testid="club-post">
              {p.imageId && <img src={`/api/images/${p.imageId}`} alt="" width={360} height={240} style={{ width: "100%", height: "auto", borderRadius: 12 }} />}
              <p style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{p.body}</p>
              {p.file && <PostFileButton blockId={blockId} file={p.file} />}
              <span className="sub"><LocalTime iso={p.at} style="date" /></span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

import { signInPath } from "@/lib/sign-in";
import { activityFor, markActivityRead } from "@tsunagu/notify";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, db } from "@/lib/server";
import { EmptyState } from "../_ui/EmptyState";
import { LocalTime } from "../_ui/LocalTime";
import { Scene } from "../_ui/Scene";
import { EmailCard } from "../_ui/EmailCard";
import { emailStatus } from "@/lib/email-status";

export const metadata: Metadata = { title: "Activity", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Only paths inside Tsunagu are links; anything else is shown without one. */
const inside = (url: string) => url.startsWith("/") && !url.startsWith("//");

/**
 * Everything Tsunagu told this person, kept whether or not a phone took the push (ADR-174): orders
 * they joined filling or giving money back, requests answered or declined, parcels sent, club
 * months, refunds, and, for creators, sales and money waiting. Opening the list marks it read.
 */
export default async function ActivityPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const { items, unread } = await activityFor(db, user.id, 100);
  if (unread > 0) await markActivityRead(db, user.id);
  const mail = await emailStatus(user.id);
  return (
    <div className="phone wide">
      <Scene height={164} bg="var(--sora-light, var(--matcha-light))" patternArt="/art/boardfshoppaid-1.svg" back={{ href: "/pocket", label: "Back to Pocket" }} tate="通知" />
      <main className="pocket-body" style={{ gap: 14 }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <h1 className="display" style={{ margin: 0, fontSize: 24 }}>Activity <span lang="ja" className="sub" style={{ fontSize: 14 }}>通知</span></h1>
          <Link href="/purchases" className="btn second small">My purchases</Link>
        </div>
        {unread > 0 && <p className="hint" role="status" data-testid="activity-unread">{unread} new since you last looked.</p>}
        {items.length === 0 && <EmptyState cast="coins" title="Nothing yet" testId="activity-empty"
          line="When something happens to your money, it is written here too, even if your phone didn't show the notification." />}
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
          {items.map((a) => {
            const body = (
              <>
                <span className="grow" style={{ display: "grid", gap: 2 }}>
                  <strong>{a.title}</strong>
                  <span className="sub">{a.body}</span>
                </span>
                <span className="sub" style={{ whiteSpace: "nowrap" }}>{!a.readAt && <span className="stamp" style={{ marginRight: 6 }}>New</span>}<LocalTime iso={a.createdAt.toISOString()} style="date" /></span>
              </>
            );
            return (
              <li key={a.id} data-testid="activity-item" data-kind={a.kind}>
                {inside(a.url)
                  ? <Link href={a.url} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }}>{body}</Link>
                  : <div className="builder-row">{body}</div>}
              </li>
            );
          })}
        </ol>
        {mail && <EmailCard initial={mail} />}
      </main>
    </div>
  );
}

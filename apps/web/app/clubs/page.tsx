import { signInPath } from "@/lib/sign-in";
import { formatAmount } from "@tsunagu/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { myMemberships } from "@/lib/memberships";
import { inArray } from "drizzle-orm";
import { users } from "@tsunagu/db";
import { EmptyState } from "../_ui/EmptyState";
import { Scene } from "../_ui/Scene";
import { currentUser, db } from "@/lib/server";

export const metadata: Metadata = { title: "My clubs" };

const LABEL = { joining: "Not joined", active: "Member", renew_due: "Renew now", grace: "Renew now", lapsed: "Ended", cancelled: "Stopped" } as const;

/** The clubs this person belongs to, with renewals that need their approval first. */
export default async function ClubsPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const mine = (await myMemberships(user.id)).filter((m) => m.member.monthsPaid > 0 || m.member.paying);
  const owners = await db.select({ id: users.id, handle: users.handle }).from(users).where(inArray(users.id, mine.length ? mine.map((m) => m.block.userId) : ["00000000-0000-0000-0000-000000000000"]));
  const handleOf = new Map(owners.map((o) => [o.id, o.handle]));
  const order = (s: string) => (s === "renew_due" || s === "grace" ? 0 : 1);
  mine.sort((a, b) => order(a.member.state) - order(b.member.state));
  return (
    <div className="phone">
      <Scene height={164} bg="var(--sakura-light)" patternArt="/art/boardfclubjoined-1.svg" back={{ href: "/pocket", label: "Back to Pocket" }} tate="会員" />
      <main className="pocket-body" style={{ gap: 14 }}>
        <h1 className="display" style={{ margin: 0, fontSize: 24 }}>My clubs <span lang="ja" className="sub" style={{ fontSize: 14 }}>会員</span></h1>
        {mine.length === 0 && <EmptyState cast="club" title="No clubs yet" testId="clubs-empty"
          line="Clubs you join show here, with each month's renewal waiting for your approval." />}
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
          {mine.map(({ block, member }) => (
            <li key={block.id}><Link href={`/${handleOf.get(block.userId)}/club?b=${block.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="my-club" data-state={member.state}>
              <span className="grow"><strong>{block.title}</strong><span className="sub">{formatAmount(block.config.price, block.asset)} a month · tsunagu/{handleOf.get(block.userId)}</span></span>
              <span className="stamp">{LABEL[member.state]}</span>
            </Link></li>
          ))}
        </ol>
      </main>
    </div>
  );
}

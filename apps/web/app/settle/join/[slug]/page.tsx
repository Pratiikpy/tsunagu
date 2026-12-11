import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { ledgers } from "@tsunagu/db";
import { ledgerView } from "@/lib/ledgers";
import { currentUser, db } from "@/lib/server";
import { JoinTab } from "./JoinTab";

export const metadata: Metadata = { title: "Join a tab", robots: { index: false } };

export default async function JoinTabPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[A-Za-z0-9_-]{16}$/.test(slug)) notFound();
  const [l] = await db.select({ id: ledgers.id, title: ledgers.title }).from(ledgers).where(eq(ledgers.inviteSlug, slug));
  if (!l) notFound();
  const user = await currentUser();
  // What the invite is for, before joining (fan audit F-19): who started it, who is in, what is on it.
  // Anyone with this link may join and see all of it, so the summary shows nothing more than that.
  const view = await ledgerView(l.id);
  const owner = view?.members.find((m) => m.id === view.ownerId)?.name ?? null;
  const total = (view?.entries ?? []).reduce((t, e) => t + BigInt(e.amount), 0n);
  return (
    <div className="phone">
      <JoinTab slug={slug} title={l.title} signedIn={Boolean(user)} owner={owner} members={view?.members.map((m) => m.name) ?? []}
        expenses={view?.entries.length ?? 0} total={total.toString()} />
    </div>
  );
}

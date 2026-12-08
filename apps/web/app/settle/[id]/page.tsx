import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isConnected } from "@tsunagu/payments";
import { isMember, ledgerView } from "@/lib/ledgers";
import { receivingPocket, roomLeft } from "@/lib/charge";
import { currentUser, db, pocketSettings, rp } from "@/lib/server";
import { Tab } from "./Tab";

export const metadata: Metadata = { title: "Settle up" };

/** One tab (F_SettleUp), for its members only. */
export default async function TabPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect(`/signin?next=${encodeURIComponent(`/settle/${id}`)}`);
  if (!(await isMember(id, user.id))) notFound();
  const view = await ledgerView(id);
  if (!view) notFound();
  // What each person I owe can take in one payment now, so the screen can offer the part that fits
  // before Pay is pressed (QA area E, finding 1). Null where the hub couldn't say or there is no pocket.
  const fits: Record<string, string | null> = {};
  for (const debt of view.plan.filter((p) => p.from === user.id)) {
    const pocket = await receivingPocket(debt.to);
    // Only a pocket that is online is asked: reading an away one would wake its hub runtime (T-16).
    // An away receiver's limit is still checked when Pay is pressed, and named then.
    const room = pocket?.tokenCiphertext && isConnected(pocket) ? await roomLeft(db, debt.to, pocket).catch(() => null) : null;
    fits[debt.to] = room === null ? null : room.toString();
  }
  return <div className="phone"><Tab view={view} me={user.id} fits={fits} inviteUrl={`${rp.origin}/settle/join/${view.inviteSlug}`} settings={pocketSettings} rpId={rp.id} /></div>;
}

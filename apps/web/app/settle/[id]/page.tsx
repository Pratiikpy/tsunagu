import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { isMember, ledgerView } from "@/lib/ledgers";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { Tab } from "./Tab";

export const metadata: Metadata = { title: "Settle up" };

/** One tab (F_SettleUp), for its members only. */
export default async function TabPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/signin");
  const { id } = await params;
  if (!(await isMember(id, user.id))) notFound();
  const view = await ledgerView(id);
  if (!view) notFound();
  return <div className="phone"><Tab view={view} me={user.id} inviteUrl={`${rp.origin}/settle/join/${view.inviteSlug}`} settings={pocketSettings} rpId={rp.id} /></div>;
}

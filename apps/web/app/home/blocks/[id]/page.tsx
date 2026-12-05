import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { listAskBlocks, listBlocks } from "@/lib/blocks";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { listUnlockBlocks } from "@/lib/unlocks";
import { AskEditor } from "./AskEditor";
import { UnlockEditor } from "./UnlockEditor";
import { TipEditor } from "./TipEditor";

export const metadata: Metadata = { title: "Edit block" };

export default async function EditBlockPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/signin");
  const { id } = await params;
  const unlock = (await listUnlockBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (unlock) {
    return <UnlockEditor id={unlock.id} status={unlock.status} title={unlock.title} config={{ ...unlock.config, price: unlock.config.price.toString() }} settings={pocketSettings} rpId={rp.id} />;
  }
  const ask = (await listAskBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (ask) {
    return <AskEditor id={ask.id} status={ask.status} name={user.displayName || user.handle || "me"} initial={{
      title: ask.title, price: ask.config.price.toString(), daysToAnswer: ask.config.daysToAnswer, maxOpen: ask.config.maxOpen, creatorPledgeKey: ask.config.creatorPledgeKey,
    }} />;
  }
  const block = (await listBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (!block) notFound();
  return (
    <TipEditor id={block.id} status={block.status} name={user.displayName || user.handle || "me"} initial={{
      title: block.title, amounts: block.config.amounts.map(String), anyAmount: block.config.anyAmount,
      messages: block.config.messages, thankYou: block.config.thankYou,
    }} />
  );
}

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { listAskBlocks, listBlocks } from "@/lib/blocks";
import { currentUser } from "@/lib/server";
import { AskEditor } from "./AskEditor";
import { TipEditor } from "./TipEditor";

export const metadata: Metadata = { title: "Edit block" };

export default async function EditBlockPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/signin");
  const { id } = await params;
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

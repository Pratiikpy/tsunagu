import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { listBlocks } from "@/lib/blocks";
import { currentUser } from "@/lib/server";
import { TipEditor } from "./TipEditor";

export const metadata: Metadata = { title: "Tip jar" };

export default async function EditBlockPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/signin");
  const { id } = await params;
  const block = (await listBlocks(user.id, { liveOnly: false })).find((b) => b.id === id);
  if (!block) notFound();
  return (
    <TipEditor id={block.id} status={block.status} name={user.displayName || user.handle || "me"} initial={{
      title: block.title, amounts: block.config.amounts.map(String), anyAmount: block.config.anyAmount,
      messages: block.config.messages, thankYou: block.config.thankYou,
    }} />
  );
}

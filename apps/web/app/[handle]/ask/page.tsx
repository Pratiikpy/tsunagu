import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { listAskBlocks } from "@/lib/blocks";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { findCreator } from "../data";
import { AskForm } from "./AskForm";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ b?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await findCreator((await params).handle);
  return { title: c ? `Ask ${c.name}` : "Not found" };
}

/** Ask a creator a paid question (design board F_Ask). */
export default async function AskPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  const { b } = await searchParams;
  const block = (await listAskBlocks(c.id, { liveOnly: true })).find((x) => x.id === b);
  if (!block) notFound();
  const user = await currentUser();
  return (
    <div className={`phone theme-${c.theme}`}>
      <AskForm handle={c.handle} name={c.name} blockId={block.id} title={block.title} price={block.config.price.toString()} days={block.config.daysToAnswer}
        signedIn={Boolean(user)} isCreator={user?.id === c.id} settings={pocketSettings} rpId={rp.id} />
    </div>
  );
}

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { keptFreeChapters, meteredBlock, paidChapters, listMeteredBlocks } from "@/lib/metered";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { findCreator } from "../data";
import { resolveBlockRef } from "@/lib/short-ref";
import { Player } from "./Player";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ b?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [c, { b: ref }] = await Promise.all([findCreator((await params).handle), searchParams]);
  const b = c ? await resolveBlockRef(c.id, ref) : null;
  const block = b ? await meteredBlock(b) : null;
  return { title: c && block ? `${block.title} by ${c.name}` : "Not found" };
}

/** Pay per chapter (F_Player, F_PlayerDone). */
export default async function ListenPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  // A shared link may carry a short reference instead of the full id (QA visual audit #26).
  const b = await resolveBlockRef(c.id, (await searchParams).b);
  if (b === null) notFound();
  // A link without a block (tsunagu/name/listen) opens the creator's first one, as the treat link does.
  if (!b) {
    const first = (await listMeteredBlocks(c.id, { liveOnly: true })).find((x) => x.config.chapters.length >= 2);
    if (first) redirect(`/${c.handle}/listen?b=${first.id}`);
    notFound();
  }
  const block = b ? await meteredBlock(b) : null;
  if (!block || block.userId !== c.id || block.status !== "live" || block.config.chapters.length < 2) notFound();
  const user = await currentUser();
  const owned = user ? (await paidChapters(user.id, block.config.chapters.map((ch) => ch.assetId))).paid : new Map();
  // A first chapter this person opened while it was free stays theirs (ADR-42).
  const kept = user ? await keptFreeChapters(user.id, block.id) : new Set<string>();
  const cfg = block.config;
  return (
    <div className={`phone theme-${c.theme}`}>
      <Player asset={block.asset} handle={c.handle} name={c.name} blockId={block.id} title={block.title} kind={cfg.kind} price={cfg.pricePerChapter.toString()} firstFree={cfg.firstFree}
        chapters={cfg.chapters.map((ch, i) => ({ title: ch.title, durationMs: ch.durationMs, owned: owned.has(ch.assetId) || kept.has(ch.assetId) || (i === 0 && cfg.firstFree), kept: kept.has(ch.assetId) && !owned.has(ch.assetId) }))}
        signedIn={Boolean(user)} isCreator={user?.id === c.id} settings={pocketSettings} rpId={rp.id} />
    </div>
  );
}

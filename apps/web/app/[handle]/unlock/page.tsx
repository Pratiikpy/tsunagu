import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { receipts } from "@tsunagu/db";
import { currentUser, db, pocketSettings, rp } from "@/lib/server";
import { paidUnlock, unlockBlock, listUnlockBlocks } from "@/lib/unlocks";
import { findCreator } from "../data";
import { UnlockView } from "./UnlockView";
import { acceptsLightning, lightningMinimum } from "@/lib/lightning";
import { resolveBlockRef } from "@/lib/short-ref";
import { lightningFloorLine } from "../../_ui/lightningFloor";
import { hasPocket } from "@/lib/fan";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ b?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [c, { b: ref }] = await Promise.all([findCreator((await params).handle), searchParams]);
  const b = c ? await resolveBlockRef(c.id, ref) : null;
  const block = b ? await unlockBlock(b) : null;
  return { title: c && block ? `${block.title} from ${c.name}` : "Not found" };
}

/** Buy an unlock (V3Unlock), then open it right here (F_Unlocked). */
export default async function UnlockPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  // A shared link may carry a short reference instead of the full id (QA visual audit #26).
  const b = await resolveBlockRef(c.id, (await searchParams).b);
  if (b === null) notFound();
  // A link without a block (tsunagu/name/unlock) opens the creator's first one, as the treat link does.
  if (!b) {
    const first = (await listUnlockBlocks(c.id, { liveOnly: true })).find((x) => x.config.assetId);
    if (first) redirect(`/${c.handle}/unlock?b=${first.id}`);
    notFound();
  }
  const block = b ? await unlockBlock(b) : null;
  if (!block || block.userId !== c.id || block.status !== "live" || !block.config.assetId) notFound();
  const user = await currentUser();
  const purchase = user ? await paidUnlock(user.id, block.id) : null;
  const paid = Boolean(purchase);
  const [receipt] = purchase ? await db.select({ slug: receipts.publicSlug }).from(receipts).where(eq(receipts.paymentRequestId, purchase.id)) : [];
  // Lightning only where its bridge fee is a small part of the price (ADR-112); below that, say why.
  const lnAccepted = user?.id !== c.id && !paid && (await acceptsLightning(c.id));
  const lnMin = lnAccepted ? await lightningMinimum(block.asset) : null;
  const lnBelow = lnMin !== null && block.config.price < lnMin;
  return (
    <div className={`phone theme-${c.theme}`}>
      <UnlockView asset={block.asset} handle={c.handle} name={c.name} blockId={block.id} title={block.title} description={block.config.description} cover={block.config.cover}
        price={block.config.price.toString()} kind={block.config.kind} fileName={block.config.fileName} bytes={block.config.bytes}
        signedIn={Boolean(user)} hasPocket={user ? await hasPocket(user.id) : false} isCreator={user?.id === c.id} paid={paid} receipt={receipt?.slug ?? null} settings={pocketSettings} rpId={rp.id}
        lightning={lnAccepted && !lnBelow} lightningFloor={lnBelow && lnMin !== null ? { min: lnMin.toString(), line: lightningFloorLine(lnMin, block.asset) } : null} />
    </div>
  );
}

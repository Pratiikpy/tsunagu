import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { releaseStaleCheckouts, shopBlock, unitsInCheckout, unitsLeft, unitsTaken, listShopBlocks } from "@/lib/shop";
import { findCreator } from "../data";
import { ShopCheckout } from "./ShopCheckout";
import { resolveBlockRef } from "@/lib/short-ref";
import { acceptsLightning, lightningMinimum } from "@/lib/lightning";
import { hasPocket } from "@/lib/fan";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ b?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [c, { b: ref }] = await Promise.all([findCreator((await params).handle), searchParams]);
  const b = c ? await resolveBlockRef(c.id, ref) : null;
  const block = b ? await shopBlock(b) : null;
  return c && block ? { title: `${block.title} from ${c.name}`, description: block.config.description || `Buy ${block.title} from ${c.name} on Tsunagu.` } : { title: "Not found" };
}

/** Buy a shop item (F_Shop). This page is also the item's pay link and QR target. */
export default async function ShopPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  // A shared link may carry a short reference instead of the full id (QA visual audit #26).
  const b = await resolveBlockRef(c.id, (await searchParams).b);
  if (b === null) notFound();
  // A link without a block (tsunagu/name/shop) opens the creator's first one, as the treat link does.
  if (!b) {
    const first = (await listShopBlocks(c.id, { liveOnly: true }))[0];
    if (first) redirect(`/${c.handle}/shop?b=${first.id}`);
    notFound();
  }
  const block = b ? await shopBlock(b) : null;
  if (!block || block.userId !== c.id || block.status !== "live") notFound();
  const user = await currentUser();
  // Checkouts nobody paid give their units back before stock is shown (QA area C, finding 3).
  if (block.config.stock !== null) await releaseStaleCheckouts(block.id);
  const left = unitsLeft(block.config, await unitsTaken(block.id));
  const inCheckout = left === 0 ? await unitsInCheckout(block.id) : 0;
  const cfg = block.config;
  const lightning = user?.id !== c.id && (await acceptsLightning(c.id));
  const lightningMin = lightning ? await lightningMinimum(block.asset) : null;
  return (
    <div className={`phone theme-${c.theme}`}>
      <ShopCheckout asset={block.asset} handle={c.handle} name={c.name} blockId={block.id} title={block.title} description={cfg.description} photo={cfg.photo} price={cfg.price.toString()}
        maxPerOrder={cfg.maxPerOrder} left={left} inCheckout={inCheckout} delivery={cfg.delivery.map((d) => ({ ...d, fee: d.fee.toString() }))}
        signedIn={Boolean(user)} hasPocket={user ? await hasPocket(user.id) : false} isCreator={user?.id === c.id} settings={pocketSettings} rpId={rp.id}
        lightning={lightning} lightningMin={lightningMin?.toString() ?? null} />
    </div>
  );
}

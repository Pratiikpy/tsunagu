import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { shopBlock, unitsLeft, unitsTaken } from "@/lib/shop";
import { findCreator } from "../data";
import { ShopCheckout } from "./ShopCheckout";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ b?: string }> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [c, { b }] = await Promise.all([findCreator((await params).handle), searchParams]);
  const block = b ? await shopBlock(b) : null;
  return c && block ? { title: `${block.title} from ${c.name}`, description: block.config.description || `Buy ${block.title} from ${c.name} on Tsunagu.` } : { title: "Not found" };
}

/** Buy a shop item (F_Shop). This page is also the item's pay link and QR target. */
export default async function ShopPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  const { b } = await searchParams;
  const block = b ? await shopBlock(b) : null;
  if (!block || block.userId !== c.id || block.status !== "live") notFound();
  const user = await currentUser();
  const left = unitsLeft(block.config, await unitsTaken(block.id));
  const cfg = block.config;
  return (
    <div className={`phone theme-${c.theme}`}>
      <ShopCheckout asset={block.asset} handle={c.handle} name={c.name} blockId={block.id} title={block.title} description={cfg.description} photo={cfg.photo} price={cfg.price.toString()}
        maxPerOrder={cfg.maxPerOrder} left={left} delivery={cfg.delivery.map((d) => ({ ...d, fee: d.fee.toString() }))}
        signedIn={Boolean(user)} isCreator={user?.id === c.id} settings={pocketSettings} rpId={rp.id} />
    </div>
  );
}

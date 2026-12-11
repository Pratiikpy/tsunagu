import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { listDiscountCodes } from "@/lib/discounts";
import { currentUser, pocketSettings } from "@/lib/server";
import { listShopBlocks } from "@/lib/shop";
import { CreatorNav } from "../../_ui/CreatorNav";
import { EditHeader } from "../../_ui/Scene";
import { DiscountManager } from "./DiscountManager";

export const metadata: Metadata = { title: "Discount codes" };

/** A creator's discount codes for her shop items (ADR-221): make, pause and remove them. */
export default async function DiscountsPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  const [codes, items] = await Promise.all([listDiscountCodes(user.id), listShopBlocks(user.id, { liveOnly: false })]);
  // What her items are priced in, so a fixed code can be made in money that will match one of them.
  const pricedIn = [...new Set(items.map((b) => b.local?.currency ?? b.asset))];
  return (
    <div className="phone wide">
      <EditHeader art="/art/boardceditshop-1.svg" bg="var(--yuzu-light)" back={{ href: "/home/shop-orders", label: "Back to Orders to send" }} title="Discount codes" jp="わりびき" />
      <main className="pocket-body" style={{ gap: 14, borderTop: 0 }}>
        <DiscountManager initial={codes} items={items.map((b) => ({ id: b.id, title: b.title, pricedIn: b.local?.currency ?? b.asset }))}
          pricedIn={pricedIn.length ? pricedIn : ["ckb"]} rusd={Boolean(pocketSettings.rusd)} />
      </main>
      <CreatorNav current="home" handle={user.handle} />
    </div>
  );
}

import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { shopOrderView } from "@/lib/shop";
import { OrderStatus } from "./OrderStatus";

export const metadata: Metadata = { title: "Order" };

/** One shop order, for its buyer (F_ShopPaid) or its seller. No one else can open it. */
export default async function ShopOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const view = await shopOrderView((await params).id);
  if (!view || (user.id !== view.buyerId && user.id !== view.creatorId)) notFound();
  return <div className="phone"><OrderStatus view={view} role={user.id === view.creatorId ? "seller" : "buyer"} /></div>;
}

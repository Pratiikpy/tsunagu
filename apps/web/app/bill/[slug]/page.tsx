import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { invoiceBySlug } from "@/lib/invoices";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { PayBill } from "./PayBill";
import { acceptsLightning } from "@/lib/lightning";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const v = await invoiceBySlug((await params).slug);
  return { title: v ? `${v.issuerName}'s bill` : "Not found", robots: { index: false } };
}

/** A client pays an invoice from its link (F_InvoicePay). Only the link's holder can open it. */
export default async function BillPage({ params }: Props) {
  const view = await invoiceBySlug((await params).slug);
  if (!view) notFound();
  const user = await currentUser();
  return <div className="phone receipt-page" style={{ background: "var(--fuji-light)" }}><PayBill view={view} signedIn={Boolean(user)} isIssuer={user?.id === view.issuerId} isPayer={Boolean(user) && user?.id === view.payerId} settings={pocketSettings} rpId={rp.id}
    lightning={user?.id !== view.issuerId && (view.state === "open" || view.state === "overdue") && (await acceptsLightning(view.issuerId))} /></div>;
}

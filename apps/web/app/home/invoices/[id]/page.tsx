import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { invoiceForIssuer } from "@/lib/invoices";
import { currentUser, rp } from "@/lib/server";
import { InvoiceDetail } from "./InvoiceDetail";

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const view = await invoiceForIssuer(user.id, (await params).id);
  if (!view) notFound();
  return <div className="phone"><InvoiceDetail view={view} payUrl={`${rp.origin}/bill/${view.slug}`} /></div>;
}

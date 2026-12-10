import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { invoiceForIssuer } from "@/lib/invoices";
import { currentUser, rp } from "@/lib/server";
import { InvoiceDetail } from "./InvoiceDetail";
import { EditHeader } from "../../../_ui/Scene";

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const view = await invoiceForIssuer(user.id, (await params).id);
  if (!view) notFound();
  return <div className="phone"><EditHeader art="/art/boardcinvoices-1.svg" bg="var(--yuzu-light)" back={{ href: "/home/invoices", label: "Back to Invoices" }} title={`Invoice ${view.number}`} jp="せいきゅうしょ" /><InvoiceDetail view={view} payUrl={`${rp.origin}/bill/${view.slug}`} /></div>;
}

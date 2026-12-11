import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { invoiceForIssuer } from "@/lib/invoices";
import { currentUser, rp } from "@/lib/server";
import { InvoiceDetail } from "./InvoiceDetail";
import { EditHeader } from "../../../_ui/Scene";
import { acceptsLightning, lightningMinimum } from "@/lib/lightning";

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const view = await invoiceForIssuer(user.id, (await params).id);
  if (!view) notFound();
  // What her client can pay with, said truthfully (creator audit P1-7): Lightning only where her pocket takes it and the bill is over its floor.
  const lnMin = (await acceptsLightning(user.id)) ? await lightningMinimum(view.assetId) : null;
  const lightning = lnMin !== null && BigInt(view.total) >= lnMin;
  return <div className="phone"><EditHeader art="/art/boardcinvoices-1.svg" bg="var(--yuzu-light)" back={{ href: "/home/invoices", label: "Back to Invoices" }} title={view.number} jp="せいきゅうしょ" /><InvoiceDetail view={view} payUrl={`${rp.origin}/bill/${view.slug}`} lightning={lightning} /></div>;
}

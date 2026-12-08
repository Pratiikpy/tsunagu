import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings } from "@/lib/server";
import { NewInvoiceForm } from "./NewInvoiceForm";

export const metadata: Metadata = { title: "New invoice" };

export default async function NewInvoicePage() {
  if (!(await currentUser())) redirect(await signInPath());
  return <NewInvoiceForm rusdAvailable={Boolean(pocketSettings.rusd)} />;
}

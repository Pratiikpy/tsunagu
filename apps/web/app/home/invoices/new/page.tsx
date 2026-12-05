import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { NewInvoiceForm } from "./NewInvoiceForm";

export const metadata: Metadata = { title: "New invoice" };

export default async function NewInvoicePage() {
  if (!(await currentUser())) redirect("/signin");
  return <NewInvoiceForm />;
}

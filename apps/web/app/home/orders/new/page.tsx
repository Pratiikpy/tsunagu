import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { NewOrderForm } from "./NewOrderForm";

export const metadata: Metadata = { title: "New group order" };

export default async function NewOrderPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  return <NewOrderForm settings={pocketSettings} rpId={rp.id} />;
}

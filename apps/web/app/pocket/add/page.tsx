import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { AddMoney } from "./AddMoney";

export const metadata: Metadata = { title: "Add money" };

export default async function AddMoneyPage() {
  if (!(await currentUser())) redirect(await signInPath());
  return <AddMoney settings={pocketSettings} rpId={rp.id} />;
}

import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { AddMoney } from "./AddMoney";
import { pocketSnapshot } from "@/lib/pocket-snapshot";

export const metadata: Metadata = { title: "Add money" };

export default async function AddMoneyPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  return <AddMoney settings={pocketSettings} rpId={rp.id} lastKnown={(await pocketSnapshot(user.id)).lastKnown} />;
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { TakeOut } from "./TakeOut";

export const metadata: Metadata = { title: "Take money out" };

export default async function TakeOutPage() {
  if (!(await currentUser())) redirect("/signin");
  return <TakeOut settings={pocketSettings} rpId={rp.id} />;
}

import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { TakeOut } from "./TakeOut";

export const metadata: Metadata = { title: "Take money out" };

/** Take money out of the phone's pocket, or with ?from=helper out of the always-on helper. */
export default async function TakeOutPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  if (!(await currentUser())) redirect(await signInPath());
  const role = (await searchParams).from === "helper" ? "helper" : "main";
  return <TakeOut settings={pocketSettings} rpId={rp.id} role={role} />;
}

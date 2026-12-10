import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { TakeOut } from "./TakeOut";
import { pocketSnapshot } from "@/lib/pocket-snapshot";

export const metadata: Metadata = { title: "Take money out" };

/** Take money out of the phone's pocket, or with ?from=helper out of the always-on helper. */
export default async function TakeOutPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const role = (await searchParams).from === "helper" ? "helper" : "main";
  // The phone's pocket as the hub last saw it; the helper's pocket is read once it is opened.
  const lastKnown = role === "main" ? (await pocketSnapshot(user.id)).lastKnown : null;
  return <TakeOut settings={pocketSettings} rpId={rp.id} role={role} lastKnown={lastKnown} />;
}

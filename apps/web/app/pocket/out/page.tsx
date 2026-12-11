import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { TakeOut } from "./TakeOut";
import { pocketSnapshot } from "@/lib/pocket-snapshot";
import { waitingFor } from "@/lib/waiting";
import { purposeLabel } from "@/lib/purposes";

export const metadata: Metadata = { title: "Take money out" };

/** Take money out of the phone's pocket, or with ?from=helper out of the always-on helper. */
export default async function TakeOutPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const role = (await searchParams).from === "helper" ? "helper" : "main";
  // The phone's pocket as the hub last saw it; the helper's pocket is read once it is opened.
  const lastKnown = role === "main" ? (await pocketSnapshot(user.id)).lastKnown : null;
  // Payments still on their way to her: one of these is what holds a take-out back, so it is named
  // with the time it lands or goes back (creator audit P1-3), never just "a payment".
  const incoming = role === "main" ? (await waitingFor(user.id, { reconcile: false })).map((w) => ({
    from: w.from, what: purposeLabel(w.purpose), amount: w.amount, assetId: w.assetId, returnsAt: w.returnsAt,
  })) : [];
  return <TakeOut settings={pocketSettings} rpId={rp.id} role={role} lastKnown={lastKnown} incoming={incoming} lightningOut={Boolean(pocketSettings.wbtc)} />;
}

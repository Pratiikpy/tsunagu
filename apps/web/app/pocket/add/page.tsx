import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { formatAmount } from "@tsunagu/core";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { heldForFan } from "@/lib/campaigns";
import { waitingForFan } from "@/lib/fan";
import { guideNetwork } from "@/lib/onboarding";
import { AddMoney, type InFlight } from "./AddMoney";
import { pocketSnapshot } from "@/lib/pocket-snapshot";

export const metadata: Metadata = { title: "Add money" };

export default async function AddMoneyPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const [snapshot, held, waiting] = await Promise.all([pocketSnapshot(user.id), heldForFan(user.id), waitingForFan(user.id)]);
  // What keeps the pocket busy, so a blocked top-up can say which hold and until when (F-14).
  const inFlight: InFlight[] = [
    // A closed order's hold settles when the creator's pocket gives it back, or at its own lock time (ADR-202).
    ...held.map((h) => ({ what: `${formatAmount(BigInt(h.paid), h.assetId)} held for ${h.title}`, until: h.closed ? h.returnsBy : new Date(Date.parse(h.deadline)).toISOString() })),
    ...waiting.map((w) => ({ what: `${formatAmount(BigInt(w.amount), w.assetId)} waiting for ${w.creator}`, until: w.returnsAt })),
  ];
  return <AddMoney settings={pocketSettings} rpId={rp.id} lastKnown={snapshot.lastKnown} network={guideNetwork()} inFlight={inFlight} />;
}

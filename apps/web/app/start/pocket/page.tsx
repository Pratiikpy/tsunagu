import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { lightningPayHref, safeReturnTo } from "@tsunagu/core";
import { guideView, recordStep } from "@/lib/onboarding";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { signInPath } from "@/lib/sign-in";
import { GuidedStart } from "./GuidedStart";

export const metadata: Metadata = { title: "Get your pocket" };

/**
 * The guided start for someone with no crypto (PLAN 10.2): make a wallet, get CKB into it, open
 * the pocket. Progress lives on the server, so leaving and coming back resumes at the same step.
 * `next` is where the person was going (a creator's page): they go back there at the end, and,
 * while they have no CKB, Pay with Lightning on that creator's page is offered first.
 */
export default async function GetStartedPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const next = safeReturnTo((await searchParams).next);
  await recordStep(user.id, "started", "reached");
  const view = await guideView(user.id);
  if (view.position === "wallet") await recordStep(user.id, "wallet", "reached");
  return <GuidedStart initial={view} settings={pocketSettings} rpId={rp.id} next={next} lightningHref={lightningPayHref(next)} />;
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { lightningPayHref, safeReturnTo } from "@tsunagu/core";
import { guideView, recordStep } from "@/lib/onboarding";
import { listBlocks } from "@/lib/blocks";
import { acceptsLightning, lightningEnabled } from "@/lib/lightning";
import { findCreator } from "../../[handle]/data";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { signInPath } from "@/lib/sign-in";
import { GuidedStart } from "./GuidedStart";
import { describeReturn } from "@/lib/return-to";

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
  const place = await describeReturn(next);
  return <GuidedStart initial={view} settings={pocketSettings} rpId={rp.id} next={next} lightningHref={await lightningOffer(next)}
    place={place ? { what: place.what, verb: place.verb } : null} fan={!user.handle} />;
}

/**
 * The "Pay with Lightning instead" link, only when it would really work: Lightning is set up on this
 * network, the guide was opened from a creator's page, that creator has a live tip jar, and her
 * pocket can take a Lightning payment now. Otherwise null, and the offer isn't shown.
 */
async function lightningOffer(next: string | null): Promise<string | null> {
  const href = lightningPayHref(next);
  if (!href || !lightningEnabled()) return null;
  const creator = await findCreator(href.split("/")[1] ?? "");
  if (!creator) return null;
  if ((await listBlocks(creator.id, { liveOnly: true })).length === 0) return null;
  return (await acceptsLightning(creator.id)) ? href : null;
}

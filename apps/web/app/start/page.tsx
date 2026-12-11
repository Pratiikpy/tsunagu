import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeReturnTo, suggestHandle } from "@tsunagu/core";
import { describeReturn } from "@/lib/return-to";
import { currentUser } from "@/lib/server";
import { FanStart } from "./FanStart";
import { StartFlow } from "./StartFlow";

export const metadata: Metadata = { title: "Get started" };

type Search = { h?: string; typed?: string; next?: string; creator?: string };

/**
 * Two ways in (ADR-170). Arriving from a creator's thing to pay (`next` names it): a fan account,
 * a name and a passkey, then the pocket, then straight back. Otherwise, or with `?creator=1`: claim a
 * link and make a page. A fan who is already signed in and has no page becomes a creator here.
 */
export default async function StartPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { h, typed, next, creator } = await searchParams;
  const returnTo = safeReturnTo(next);
  const initialHandle = typeof h === "string" ? suggestHandle(h) : "";
  const typedText = typeof typed === "string" ? typed.slice(0, 40) : "";
  const user = await currentUser();
  if (user) {
    if (user.handle || creator !== "1") redirect(returnTo ?? "/home");
    return <StartFlow claimOnly initialHandle={initialHandle} typed={typedText} returnTo={returnTo} />;
  }
  const place = creator === "1" ? null : await describeReturn(returnTo);
  if (place && returnTo) return <FanStart returnTo={returnTo} what={place.what} creator={place.creator} verb={place.verb} />;
  return <StartFlow initialHandle={initialHandle} typed={typedText} returnTo={returnTo} />;
}

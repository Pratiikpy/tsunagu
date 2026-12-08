import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { activePocket } from "@/lib/payments";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { HelperScreen } from "./HelperScreen";

export const metadata: Metadata = { title: "Helper" };

/**
 * The helper: a second pocket on a computer the creator leaves on. While her phone is away, sales
 * land here instead of waiting for her, so fans and apps can buy at any hour.
 */
export default async function HelperPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const [main, helper] = await Promise.all([activePocket(user.id, "main"), activePocket(user.id, "helper")]);
  return <HelperScreen hasMain={Boolean(main)} hasHelper={Boolean(helper)} name={user.displayName || user.handle || ""} settings={pocketSettings} rpId={rp.id} />;
}

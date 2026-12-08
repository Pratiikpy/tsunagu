import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { waitingFor } from "@/lib/waiting";
import { EditHeader } from "../../_ui/Scene";
import { AcceptScreen } from "./AcceptScreen";

export const metadata: Metadata = { title: "Waiting for you" };

/**
 * Money waiting for the creator (design board C_Accept). Reached from the "waiting" push and from
 * Home and Money. Each payment is read from the hub before it is listed.
 */
export default async function WaitingPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  const items = await waitingFor(user.id, { reconcile: true });
  return (
    <div className="phone">
      <EditHeader art="/art/c_accept-1.svg" bg="var(--yuzu-light)" back={{ href: "/money", label: "Back to Money" }} title="Waiting for you" jp="まってるよ" />
      <main className="pocket-body accept-body" style={{ borderTop: 0 }} data-testid="waiting-screen">
        <AcceptScreen items={items} serverNow={Date.now()} settings={pocketSettings} rpId={rp.id} />
      </main>
    </div>
  );
}

import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { blocks, campaigns } from "@tsunagu/db";
import { isConnected } from "@tsunagu/payments";
import { activePocket } from "@/lib/payments";
import { currentUser, db } from "@/lib/server";
import { SettingsHeader } from "../SettingsHeader";
import { HELPER_RECEIVES, HOLDS_STAY_ON_PHONE } from "@/lib/away-copy";

export const metadata: Metadata = { title: "New phone and helper" };
export const dynamic = "force-dynamic";

/** Move to a new phone, and the helper (design board C_Devices), with this person's real state. */
export default async function DevicesPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  const helper = await activePocket(user.id, "helper");
  // "On" only while the helper page is really open and talking to the hub, the same test the
  // server uses to route a sale to it (isConnected).
  const helperState = !helper ? "none" : isConnected(helper) ? "on" : "off";
  const open = await db.select({ id: campaigns.id, title: blocks.title }).from(campaigns).innerJoin(blocks, eq(campaigns.blockId, blocks.id))
    .where(and(eq(blocks.userId, user.id), inArray(campaigns.status, ["open", "filled"]), inArray(campaigns.kind, ["group_order", "goal"])));
  return (
    <div className="phone">
      <SettingsHeader title="Move to a new phone" jp="ひっこし" back="/home/settings" art="/art/c_devices-1.svg" overlay />
      <main className="pocket-body" style={{ borderTop: 0, gap: 12 }}>
        <section className="card" aria-labelledby="move-title" style={{ gap: 10 }}>
          <h2 id="move-title" className="label" style={{ margin: 0 }}>Moving to a new phone, with the old one still working</h2>
          <p className="sub" style={{ margin: 0 }}>Your key stays on one phone at a time. Four steps, in this order:</p>
          <ol className="num-steps" data-testid="move-steps">
            <li><span>Finish or close open orders{open.length > 0 ? <> · <strong>{open.length === 1 ? `${open[0]?.title} is still open` : `${open.length} are still open`}</strong></> : null}</span></li>
            <li><span><Link href="/pocket/out">Take everything out</Link>: it goes to your CKB wallet</span></li>
            <li><span>Sign in on the new phone with your passkey</span></li>
            <li><span>Set up your pocket again: your blocks take money again</span></li>
          </ol>
        </section>
        <section className="card" aria-labelledby="lost-title" style={{ gap: 8 }}>
          <h2 id="lost-title" className="label" style={{ margin: 0 }}>Lost the old phone?</h2>
          <p className="sub" style={{ margin: 0 }}>Sign in on the new phone, open your pocket and tap <strong>I lost that phone</strong>. Your backup brings the money back to your wallet. <Link href="/home/settings/backup">How it works</Link></p>
        </section>
        <section className="card" aria-labelledby="helper-title" style={{ gap: 8 }}>
          <h2 id="helper-title" className="label" style={{ margin: 0 }}>Helper</h2>
          <p className="lead" style={{ margin: 0 }} data-testid="helper-status" data-state={helperState}>{helperState === "on" ? "On" : helperState === "off" ? "Set up, not running now" : "Not set up"}</p>
          {helperState === "off" && <p className="sub" style={{ margin: 0 }} data-testid="helper-off-hint">Open the helper page on that computer and leave it open: it is on only while that page is open.</p>}
          <p className="sub" style={{ margin: 0 }}>A helper is a second pocket on a computer you leave on. While your phone is away, {HELPER_RECEIVES} land there instead of waiting for you. {HOLDS_STAY_ON_PHONE}</p>
          <Link href="/helper" className="btn second">{helper ? "Open the helper" : "Set up a helper"}</Link>
        </section>
      </main>
    </div>
  );
}

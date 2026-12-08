import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings } from "@/lib/server";
import { BackupStatus } from "../../../pocket/BackupStatus";
import { SettingsHeader } from "../SettingsHeader";
import { WalletCheck } from "./WalletCheck";

export const metadata: Metadata = { title: "If you lose this phone" };
export const dynamic = "force-dynamic";

/** If you lose this phone (design board C_Backup), as it works now (ADR-14 recovery). */
export default async function BackupPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  return (
    <div className="phone">
      <SettingsHeader title="If you lose this phone" jp="あんしん" back="/home/settings" art="/art/c_backup-1.svg" />
      <main className="pocket-body" style={{ borderTop: 0, gap: 12 }}>
        <p className="lead" style={{ margin: 0 }}>Your pocket is backed up to your passkey before every payment it signs. Sign in on a new phone, open your pocket, and tap <strong>I lost that phone</strong>: your money comes back to your wallet.</p>
        <BackupStatus refreshKey="settings" />
        <section className="card" aria-labelledby="safe-title" style={{ gap: 6, background: "var(--matcha-light)" }}>
          <h2 id="safe-title" className="label" style={{ margin: 0 }}>Safe</h2>
          <ul className="check-list ok">
            <li>Your page, your name tsunagu/{user.handle} and your record.</li>
            <li>Your balance comes back to the CKB wallet you filled it from, after the network&apos;s safety wait (about 4 hours).</li>
            <li>Money you had put into an order comes back once its hold runs out, unless the order filled; your balance waits for it and comes back with it.</li>
          </ul>
        </section>
        <section className="card" aria-labelledby="lost-title" style={{ gap: 6, background: "var(--sakura-light)" }}>
          <h2 id="lost-title" className="label" style={{ margin: 0 }}>Lost</h2>
          <ul className="check-list no"><li>Payments still waiting for you go back to the people who sent them.</li></ul>
        </section>
        <WalletCheck settings={pocketSettings} />
        <Link href="/home/settings/devices" className="see-all">Moving to a new phone? See the steps</Link>
      </main>
    </div>
  );
}

import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { HELPER_RECEIVES, INSTANT_WAIT_WORDS } from "@/lib/away-copy";
import { eq } from "drizzle-orm";
import { notifyPrefsFromJson, savedTimeZone } from "@tsunagu/core";
import { users } from "@tsunagu/db";
import { currentUser, db } from "@/lib/server";
import { NotifyCard } from "../../../_ui/NotifyCard";
import { SettingsHeader } from "../SettingsHeader";
import { NotifyPrefsForm } from "./NotifyPrefsForm";
import { EmailCard } from "../../../_ui/EmailCard";
import { emailStatus } from "@/lib/email-status";

export const metadata: Metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

/** Notifications (design board C_Notifications): this browser's push, and which kinds to send. */
export default async function NotificationsPage() {
  const user = await currentUser();
  const mail = user ? await emailStatus(user.id) : null;
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  const [me] = await db.select({ prefs: users.notifyPrefs }).from(users).where(eq(users.id, user.id));
  const prefs = notifyPrefsFromJson(me?.prefs);
  return (
    <div className="phone">
      <SettingsHeader title="Notifications" jp="おしらせ" back="/home/settings" art="/art/c_notifications-1.svg" overlay />
      <main className="pocket-body" style={{ borderTop: 0, gap: 12 }}>
        <p className="lead" style={{ margin: 0 }}>Waiting money needs you. A treat, sale or club month sent while your app is closed waits {INSTANT_WAIT_WORDS}, then is released back to the sender; Money shows the exact time for each. Keep these on, or <Link href="/helper">set up a helper</Link> on a computer you leave on: it takes {HELPER_RECEIVES} for you.</p>
        <NotifyCard />
        <NotifyPrefsForm off={[...prefs.off]} quietHours={prefs.quietHours} timeZone={savedTimeZone(me?.prefs)} />
        {mail && <EmailCard initial={mail} />}
      </main>
    </div>
  );
}

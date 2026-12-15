import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { avatarOf, NOTIFY_GROUPS, notifyPrefsFromJson } from "@tsunagu/core";
import { users } from "@tsunagu/db";
import { activePocket } from "@/lib/payments";
import { currentUser, db } from "@/lib/server";
import { ICONS as SET } from "../../_boards/C_Settings";
import { CreatorAvatar } from "../../_ui/CreatorAvatar";
import { CreatorNav } from "../../_ui/CreatorNav";
import { Svg } from "../../_ui/Svg";
import { SceneImg, tileVar } from "../../_ui/SceneArt";
import { SignOut } from "../SignOut";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

const LOOK_NAME: Record<string, string> = { sticker: "Sticker", mochi: "Mochi", notebook: "Notebook", washi: "Sticker" };

/** Settings (design board C_Settings): the creator's profile, page and safety, in one place. */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const saved = (await searchParams).saved === "profile";
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  const [me] = await db.select({ name: users.displayName, bio: users.bio, theme: users.theme, prefs: users.notifyPrefs, avatar: users.avatar }).from(users).where(eq(users.id, user.id));
  const helper = await activePocket(user.id, "helper");
  const prefs = notifyPrefsFromJson(me?.prefs);
  // Counted from the kinds the Notifications page lists, never a number written here (it said "-1 of 6").
  const kindsOn = NOTIFY_GROUPS.filter((g) => !prefs.off.includes(g)).length;
  const kindsLine = kindsOn === NOTIFY_GROUPS.length ? "Waiting money, filled orders, deadlines" : kindsOn === 0 ? "All kinds off" : `${kindsOn} of ${NOTIFY_GROUPS.length} kinds on`;
  const name = me?.name || user.handle;
  const rows: Array<{ href: string; icon: number; tint: string; title: string; sub: string; testid?: string }> = [
    { href: `/${user.handle}`, icon: 2, tint: "var(--sakura-light)", title: "Your link", sub: `mytsunagu.online/${user.handle}` },
    { href: "/look?from=settings", icon: 4, tint: "var(--yuzu-light)", title: "Page look", sub: LOOK_NAME[me?.theme ?? "sticker"] ?? "Sticker" },
    { href: "/home/settings/notifications", icon: 6, tint: "var(--yuzu-light)", title: "Notifications", sub: kindsLine, testid: "settings-notifications" },
    { href: "/home/settings/backup", icon: 8, tint: "var(--sakura-light)", title: "If you lose this phone", sub: "Backed up to your passkey" },
    { href: "/home/settings/devices", icon: 10, tint: "var(--fuji-light)", title: "New phone and helper", sub: helper ? "Helper on" : "Helper not set up" },
    { href: "/home/settings/help#fees", icon: 12, tint: "var(--matcha-light)", title: "Fees", sub: "1% on payments you receive" },
    { href: "/home/settings/help", icon: 14, tint: "var(--matcha-light)", title: "Help", sub: "How held money works" },
  ];
  return (
    <div className="phone wide">
      <header className="settings-head" style={tileVar("/art/c_settings-1.svg")}>
        <SceneImg art="/art/c_settings-1.svg" width={390} height={122} />
        <h1 className="display">Settings</h1>
        <span lang="ja" className="sub-jp" aria-hidden="true">せってい</span>
      </header>
      <main className="pocket-body" style={{ borderTop: 0, gap: 12 }}>
        {saved && <p className="note-row ok saved-note" role="status" data-testid="profile-saved">Saved: fans see your name and picture at the top of your page.</p>}
        <div className="profile-card" data-testid="settings-profile">
          <CreatorAvatar avatar={avatarOf(me?.avatar)} label="Your picture" size="small" />
          <span className="who"><strong>{name}</strong><span>{me?.bio || "Add a line about what you make"}</span></span>
          <Link href="/home/settings/profile" className="chip-link press"><Svg svg={SET[1] as string} />Edit</Link>
        </div>
        <nav aria-label="Settings" className="settings-list">
          <ul>
            {rows.map((r) => (
              <li key={r.href}>
                <Link href={r.href} className="settings-row press" data-testid={r.testid}>
                  <span className="tile" style={{ background: r.tint }}><Svg svg={SET[r.icon] as string} /></span>
                  <span className="text"><strong>{r.title}</strong><span>{r.sub}</span></span>
                  <Svg svg={SET[3] as string} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <a href="/api/money/export" className="btn second" download><Svg svg={SET[16] as string} />Export all payments and receipts</a>
        <SignOut />
      </main>
      <CreatorNav current="home" handle={user.handle} />
    </div>
  );
}

import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { avatarOf } from "@tsunagu/core";
import { users } from "@tsunagu/db";
import { currentUser, db } from "@/lib/server";
import { SettingsHeader } from "../SettingsHeader";
import { ProfileForm } from "./ProfileForm";

export const metadata: Metadata = { title: "Your name and line" };
export const dynamic = "force-dynamic";

/** The name and one-line bio fans see at the top of the page. */
export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  // From Home's first steps, saving goes back to Home, where the step shows done (creator audit P3-25).
  const fromHome = (await searchParams).from === "home";
  const [me] = await db.select({ name: users.displayName, bio: users.bio, avatar: users.avatar }).from(users).where(eq(users.id, user.id));
  return (
    <div className="phone">
      <SettingsHeader title="Your name" jp="なまえ" back={fromHome ? "/home" : "/home/settings"} />
      <main className="pocket-body" style={{ borderTop: 0, gap: 12 }}>
        <ProfileForm handle={user.handle} name={me?.name ?? ""} bio={me?.bio ?? ""} avatar={avatarOf(me?.avatar)} returnTo={fromHome ? "/home" : "/home/settings"} />
      </main>
    </div>
  );
}

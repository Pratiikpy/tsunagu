import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { safeReturnTo, themeOf } from "@tsunagu/core";
import { users } from "@tsunagu/db";
import { currentUser, db } from "@/lib/server";
import { LookPicker } from "./LookPicker";

export const metadata: Metadata = { title: "Pick a look" };

/**
 * Onboarding step 3 of 3, where the sign-up lands, and later a settings screen (design board
 * V3Themes): opened from Settings or the desktop builder (`?from=`), it has no step, and Back and
 * Use return to where it was opened from. A sign-up that began at an invite (`?next=`) goes back to it.
 */
export default async function LookPage({ searchParams }: { searchParams: Promise<{ from?: string; next?: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const { from, next } = await searchParams;
  // A page's look: someone without a page (a fan, ADR-170) makes one first.
  if (!user.handle) redirect(`/start?creator=1${next ? `&next=${encodeURIComponent(next)}` : ""}`);
  const [u] = await db.select({ theme: users.theme }).from(users).where(eq(users.id, user.id));
  return <LookPicker current={themeOf(u?.theme)} onboarding={from === undefined} returnTo={from === "settings" ? "/home/settings" : safeReturnTo(next) ?? "/home"} />;
}

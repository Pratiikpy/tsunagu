import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { themeOf } from "@tsunagu/core";
import { users } from "@tsunagu/db";
import { currentUser, db } from "@/lib/server";
import { LookPicker } from "./LookPicker";

export const metadata: Metadata = { title: "Pick a look" };

/** Onboarding step 3 of 3, and later a settings screen (design board V3Themes). */
export default async function LookPage() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  const [u] = await db.select({ theme: users.theme }).from(users).where(eq(users.id, user.id));
  return <LookPicker current={themeOf(u?.theme)} />;
}

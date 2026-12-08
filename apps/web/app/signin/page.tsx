import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeReturnTo } from "@tsunagu/core";
import { currentUser } from "@/lib/server";
import { SignIn } from "./SignIn";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  // `next`: where the person was going (an invite they opened signed out); they return there.
  const returnTo = safeReturnTo((await searchParams).next);
  if (await currentUser()) redirect(returnTo ?? "/home");
  return <SignIn returnTo={returnTo} />;
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { safeReturnTo, suggestHandle } from "@tsunagu/core";
import { currentUser } from "@/lib/server";
import { StartFlow } from "./StartFlow";

export const metadata: Metadata = { title: "Claim your link" };

export default async function StartPage({ searchParams }: { searchParams: Promise<{ h?: string; typed?: string; next?: string }> }) {
  const { h, typed, next } = await searchParams;
  // `next`: where the person was going (an invite they opened signed out); they return there.
  const returnTo = safeReturnTo(next);
  if (await currentUser()) redirect(returnTo ?? "/home");
  // A suggested name (from the landing page or a not-found page) is only a starting value; it is
  // made link-safe here and checked as typed. `typed` is what the person typed before that.
  return <StartFlow initialHandle={typeof h === "string" ? suggestHandle(h) : ""} typed={typeof typed === "string" ? typed.slice(0, 40) : ""} returnTo={returnTo} />;
}

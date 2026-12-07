import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { suggestHandle } from "@tsunagu/core";
import { currentUser } from "@/lib/server";
import { StartFlow } from "./StartFlow";

export const metadata: Metadata = { title: "Claim your link" };

export default async function StartPage({ searchParams }: { searchParams: Promise<{ h?: string; typed?: string }> }) {
  if (await currentUser()) redirect("/home");
  // A suggested name (from the landing page or a not-found page) is only a starting value; it is
  // made link-safe here and checked as typed. `typed` is what the person typed before that.
  const { h, typed } = await searchParams;
  return <StartFlow initialHandle={typeof h === "string" ? suggestHandle(h) : ""} typed={typeof typed === "string" ? typed.slice(0, 40) : ""} />;
}

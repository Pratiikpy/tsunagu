import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { StartFlow } from "./StartFlow";

export const metadata: Metadata = { title: "Claim your link" };

export default async function StartPage({ searchParams }: { searchParams: Promise<{ h?: string }> }) {
  if (await currentUser()) redirect("/home");
  // A suggested name (from a not-found page) is only a starting value; it is validated as typed.
  const h = (await searchParams).h;
  return <StartFlow initialHandle={typeof h === "string" ? h.toLowerCase().slice(0, 30) : ""} />;
}

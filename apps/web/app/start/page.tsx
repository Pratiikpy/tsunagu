import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { StartFlow } from "./StartFlow";

export const metadata: Metadata = { title: "Claim your link" };

export default async function StartPage() {
  if (await currentUser()) redirect("/home");
  return <StartFlow />;
}

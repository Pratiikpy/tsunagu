import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { recentActivity } from "./activity";
import { PocketScreen } from "./PocketScreen";

export const metadata: Metadata = { title: "Your pocket" };

export default async function PocketPage() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  return <PocketScreen settings={pocketSettings} rpId={rp.id} activity={await recentActivity(user.id)} />;
}

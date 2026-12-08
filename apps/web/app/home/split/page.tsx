import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/server";
import { currentSplit, ownerBlocks } from "@/lib/splits";
import { SplitEditor } from "./SplitEditor";

export const metadata: Metadata = { title: "Split with friends" };

export default async function SplitPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  const [split, blocks] = await Promise.all([currentSplit(user.id), ownerBlocks(user.id)]);
  return <SplitEditor me={user.displayName || user.handle} initial={split} blocks={blocks.map((b) => ({ id: b.id, title: b.title, type: b.type }))} />;
}

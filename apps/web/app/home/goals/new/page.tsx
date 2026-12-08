import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { NewGoalForm } from "./NewGoalForm";

export const metadata: Metadata = { title: "Funding goal" };

export default async function NewGoalPage() {
  if (!(await currentUser())) redirect(await signInPath());
  return <NewGoalForm settings={pocketSettings} rpId={rp.id} />;
}

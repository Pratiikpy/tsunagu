import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { askView, askViewFor } from "@/lib/asks";
import { currentUser, pocketSettings, rp } from "@/lib/server";
import { AskThread } from "./AskThread";
import { listBlocks } from "@/lib/blocks";
import { feedbackFor, isBlockedFromRequests } from "@/lib/request-safety";

export const metadata: Metadata = { title: "Request" };

/**
 * One request (a question, a commission or a booking), seen by the asker (F_AskHeld,
 * F_AskAnswered, F_AskRefunded) or the creator (C_AnswerAsk). No one else can open it.
 */
export default async function AskPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const view = await askView((await params).id);
  if (!view || (user.id !== view.askerId && user.id !== view.creatorId)) notFound();
  const role = user.id === view.creatorId ? "creator" : "asker";
  const hasTreat = role === "asker" && (await listBlocks(view.creatorId, { liveOnly: true })).length > 0;
  const feedback = role === "asker" ? await feedbackFor(view.id) : null;
  const blocked = role === "creator" && view.askerId ? await isBlockedFromRequests(view.creatorId, view.askerId) : false;
  return <div className="phone"><AskThread view={askViewFor(view, role)} role={role} hasTreat={hasTreat} settings={pocketSettings} rpId={rp.id} feedback={feedback} blocked={blocked} /></div>;
}

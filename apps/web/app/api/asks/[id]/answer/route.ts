import { eq } from "drizzle-orm";
import { validateAnswer } from "@tsunagu/core";
import { asks } from "@tsunagu/db";
import { askView } from "@/lib/asks";
import { db, jsonError, requireUser } from "@/lib/server";

/** What a booking's delivery says when the creator adds nothing. */
const SESSION_DONE = "Session done. Thank you!";

/**
 * The creator delivers (C_AnswerAsk): an answer, a commission's message (its file uploaded first),
 * or a booking marked done once its session has started. The delivery is stored first; only then
 * will the oracle sign and the creator's pocket settle the held payment. It cannot be changed.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await askView((await params).id);
  if (!view || view.creatorId !== user.id) return jsonError(404, "No such request");
  if (view.declined) return jsonError(409, "You said you couldn't do this one; the money went back");
  if (view.state !== "held") return jsonError(409, view.state === "refunded" ? "The time has passed; the money went back" : "This isn't waiting for you");
  const body = (await request.json().catch(() => null)) as { answer?: unknown } | null;
  const raw = typeof body?.answer === "string" ? body.answer : "";
  const text = view.kind === "booking" && !raw.trim() ? SESSION_DONE : raw;
  const check = validateAnswer(text);
  if (!check.ok) return jsonError(400, view.kind === "commission" && !text.trim() ? "Write a message to go with your piece" : check.reason);
  if (view.kind === "booking" && view.slotAt && Date.parse(view.slotAt) > Date.now()) return jsonError(409, "You can mark the session done once it has started");
  if (Date.parse(view.deadline) <= Date.now()) return jsonError(409, "The time has passed; the money goes back");
  if (!view.answer) await db.update(asks).set({ answer: text.trim(), answeredAt: new Date(), status: "answered" }).where(eq(asks.id, view.id));
  return Response.json({ campaignId: view.campaignId });
}

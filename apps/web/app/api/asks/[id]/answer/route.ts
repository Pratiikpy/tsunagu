import { eq } from "drizzle-orm";
import { validateAnswer } from "@tsunagu/core";
import { asks } from "@tsunagu/db";
import { askView } from "@/lib/asks";
import { db, jsonError, requireUser } from "@/lib/server";

/**
 * The creator answers (C_AnswerAsk). The answer is stored first; only then will the oracle sign,
 * and the creator's pocket settle the held payment. An answer cannot be changed once given.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const view = await askView((await params).id);
  if (!view || view.creatorId !== user.id) return jsonError(404, "No such question");
  if (view.state !== "held") return jsonError(409, view.state === "refunded" ? "The time to answer has passed; the money went back" : "This question isn't waiting for an answer");
  const body = (await request.json().catch(() => null)) as { answer?: unknown } | null;
  if (typeof body?.answer !== "string") return jsonError(400, "Write your answer");
  const check = validateAnswer(body.answer);
  if (!check.ok) return jsonError(400, check.reason);
  if (Date.parse(view.deadline) <= Date.now()) return jsonError(409, "The time to answer has passed; the money goes back");
  if (!view.answer) await db.update(asks).set({ answer: body.answer.trim(), answeredAt: new Date(), status: "answered" }).where(eq(asks.id, view.id));
  return Response.json({ campaignId: view.campaignId });
}

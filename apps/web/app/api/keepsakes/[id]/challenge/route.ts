import { requireUser } from "@/lib/server";
import { holderChallenge } from "@/lib/keepsakes";
import { keepsakeAnswer } from "@/lib/keepsake-route";

/** A one-time challenge for whoever holds this keepsake to sign with their wallet. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  return keepsakeAnswer("challenge", async () => Response.json(await holderChallenge((await params).id), { headers: { "cache-control": "no-store" } }));
}

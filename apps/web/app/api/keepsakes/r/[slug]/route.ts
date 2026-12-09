import { currentUser, jsonError } from "@/lib/server";
import { keepsakeView } from "@/lib/keepsakes";
import { keepsakeAnswer } from "@/lib/keepsake-route";

/**
 * A receipt's keepsake, as anyone with the receipt link sees it: whether it is kept on chain, its
 * Spore and transactions, and who holds it now (read from the chain). The buyer also learns whether
 * they may keep it.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  return keepsakeAnswer("view", async () => {
    const user = await currentUser();
    const view = await keepsakeView((await params).slug, user?.id ?? null);
    if (!view) return jsonError(404, "No such receipt");
    return Response.json(view, { headers: { "cache-control": "no-store" } });
  });
}

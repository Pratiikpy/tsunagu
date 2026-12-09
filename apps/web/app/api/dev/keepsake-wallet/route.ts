import { jsonError, requireUser } from "@/lib/server";
import { devKeepsakeWallet } from "@/lib/keepsakes";
import { keepsakeAnswer } from "@/lib/keepsake-route";

/**
 * Dev chain only: this person's own funded test wallet for keepsakes, so the whole wallet path
 * (CCC, signatures, a gift from one account to another) runs in automated tests. Never elsewhere.
 */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  return keepsakeAnswer("dev-wallet", async () => {
    const w = await devKeepsakeWallet(user.id);
    return w ? Response.json(w, { headers: { "cache-control": "no-store" } }) : jsonError(404, "Not available");
  });
}

import { requireUser } from "@/lib/server";
import { prepareMint } from "@/lib/keepsakes";
import { jsonBody, keepsakeAnswer } from "@/lib/keepsake-route";

/**
 * Step one of keeping a receipt on chain, for its buyer: the content, the creator's cluster and the
 * issuer cell to build with. 202 while the cluster or the issuer's cells are still on their way.
 */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  return keepsakeAnswer("prepare", async () => {
    const body = await jsonBody(request);
    const plan = await prepareMint((await params).slug, user.id, body.lock);
    return plan ? Response.json(plan) : Response.json({ wait: true }, { status: 202 });
  });
}

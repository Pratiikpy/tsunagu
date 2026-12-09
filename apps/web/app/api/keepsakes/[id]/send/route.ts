import { requireUser } from "@/lib/server";
import { relayHolderTx } from "@/lib/keepsakes";
import { jsonBody, keepsakeAnswer } from "@/lib/keepsake-route";

/** Send a holder's own signed gift or melt of this keepsake, once it is checked to do only that. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  return keepsakeAnswer("send", async () => {
    const body = await jsonBody(request);
    return Response.json(await relayHolderTx((await params).id, user.id, body.action, body.tx));
  });
}

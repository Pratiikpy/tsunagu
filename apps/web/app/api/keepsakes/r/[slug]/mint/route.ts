import { requireUser } from "@/lib/server";
import { finishMint } from "@/lib/keepsakes";
import { jsonBody, keepsakeAnswer } from "@/lib/keepsake-route";

/** Step two: the buyer's signed mint. Tsunagu checks it, co-signs for the cluster and sends it. */
export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  return keepsakeAnswer("mint", async () => {
    const body = await jsonBody(request);
    return Response.json(await finishMint((await params).slug, user.id, body.tx));
  });
}

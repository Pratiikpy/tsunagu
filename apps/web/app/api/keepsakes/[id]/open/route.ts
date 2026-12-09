import { requireUser } from "@/lib/server";
import { openAsHolder } from "@/lib/keepsakes";
import { jsonBody, keepsakeAnswer } from "@/lib/keepsake-route";

/** A signed challenge: if this wallet holds the keepsake now, what it opens. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (!user) return error;
  return keepsakeAnswer("open", async () => {
    const body = await jsonBody(request);
    return Response.json(await openAsHolder((await params).id, user.id, body), { headers: { "cache-control": "no-store" } });
  });
}

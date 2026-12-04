import { handleAvailable } from "@tsunagu/auth";
import { db } from "@/lib/server";

export async function GET(request: Request) {
  const handle = (new URL(request.url).searchParams.get("h") ?? "").trim().toLowerCase();
  return Response.json(await handleAvailable(db, handle));
}

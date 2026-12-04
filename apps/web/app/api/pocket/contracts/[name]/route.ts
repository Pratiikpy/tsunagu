import { readFile } from "node:fs/promises";
import path from "node:path";
import { jsonError } from "@/lib/server";

const ALLOWED = new Set(["funding-lock", "commitment-lock", "auth"]);

/** Fiber's contract binaries the pocket checks the chain against (served from a fixed directory). */
export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!ALLOWED.has(name)) return jsonError(404, "Unknown contract");
  const dir = process.env.CONTRACTS_DIR;
  if (!dir) return jsonError(500, "Contracts are not configured");
  const bytes = await readFile(path.join(dir, name));
  return new Response(new Uint8Array(bytes), { headers: { "content-type": "application/octet-stream", "cache-control": "public, max-age=86400, immutable" } });
}

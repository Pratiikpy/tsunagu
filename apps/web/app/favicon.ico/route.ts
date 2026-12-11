import { icoFromPng } from "@/lib/ico";
import { iconPng } from "@/lib/icon-art";

export const runtime = "nodejs";

/** /favicon.ico, for the clients that ask for it by name (feed readers, old browsers, chat apps): ADR-177. */
export async function GET() {
  const png = new Uint8Array(await iconPng(48, { rounded: true }).arrayBuffer());
  return new Response(Buffer.from(icoFromPng(png, 48)), {
    headers: { "content-type": "image/x-icon", "cache-control": "public, max-age=86400" },
  });
}

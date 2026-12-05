import { currentRates } from "@/lib/rates";

/** CKB in local currencies, for display. No sign-in needed; nothing about the viewer is used. */
export async function GET() {
  const rates = await currentRates();
  if (!rates) return Response.json({ error: "Rates are unavailable right now" }, { status: 503, headers: { "cache-control": "no-store" } });
  return Response.json(rates, { headers: { "cache-control": "public, max-age=300" } });
}

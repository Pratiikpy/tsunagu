import { and, eq } from "drizzle-orm";
import { STEP_UP_FRESH_MS } from "@tsunagu/auth";
import { pockets } from "@tsunagu/db";
import { pushTo } from "@/lib/push";
import { hasStepUp, STEP_UP_NEEDED } from "@/lib/step-up";
import { HubError } from "@tsunagu/gateway";
import { pocketRole } from "@/lib/payments";
import { db, encryptToken, gateway, jsonError, requireUser } from "@/lib/server";

/**
 * Register the browser pocket's tenant with the hub and bind it to the signed-in user, as their main
 * pocket or, from an always-on computer, as their helper (only once a main pocket exists).
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { request?: { root_signer_pubkey?: unknown } } | null;
  const reg = body?.request;
  if (!reg || typeof reg.root_signer_pubkey !== "string") return jsonError(400, "Missing registration request");
  const role = pocketRole(request);
  // A pocket that receives the person's sales is attached only after a fresh passkey check with user
  // verification: a session cookie alone can't add a helper or replace a closed pocket (audit 06, M1).
  if (!(await hasStepUp(request, user.id, STEP_UP_FRESH_MS))) return jsonError(403, STEP_UP_NEEDED);
  const [existing] = await db.select({ id: pockets.id }).from(pockets).where(and(eq(pockets.userId, user.id), eq(pockets.status, "active"), eq(pockets.role, role)));
  if (existing) return jsonError(409, role === "helper" ? "You already have a helper" : "You already have a pocket");
  if (role === "helper") {
    const [main] = await db.select({ id: pockets.id }).from(pockets).where(and(eq(pockets.userId, user.id), eq(pockets.status, "active"), eq(pockets.role, "main")));
    if (!main) return jsonError(409, "Set up your pocket on your phone first; the helper works beside it");
  }
  try {
    const result = (await gateway.registerTenant(reg)) as { tenant: { tenant_id: string }; access_token: string; expires_at_ms: string };
    await gateway.ensureTenant(result.tenant.tenant_id);
    await db.insert(pockets).values({
      userId: user.id, role, rootSignerPubkey: reg.root_signer_pubkey, tenantId: result.tenant.tenant_id,
      tokenCiphertext: encryptToken(result.access_token), tokenExpiresAt: new Date(Number(BigInt(result.expires_at_ms))),
    });
    // Tell the person on every device they get notifications on: a pocket they didn't attach is
    // noticed at once (audit 06, M1).
    await pushTo(user.id, {
      title: role === "helper" ? "A helper was added to your pocket" : "A new pocket was set up",
      body: role === "helper" ? "It takes your sales while your phone is away. If this wasn't you, open Tsunagu now and check your pocket." : "Your payments now go to this new pocket. If this wasn't you, open Tsunagu now and check your pocket.",
      url: "/pocket", tag: `pocket-attached-${role}`,
    }).catch(() => 0);
    return Response.json(result);
  } catch (e) {
    if (e instanceof HubError) {
      // The hub keeps a limited number of pockets awake; idle ones are put to sleep every minute.
      if (/active tenant limit/.test(e.message)) return jsonError(503, "Tsunagu is busy right now. Please try again in a minute.");
      return jsonError(502, "The hub could not register your pocket. Please try again.");
    }
    throw e;
  }
}

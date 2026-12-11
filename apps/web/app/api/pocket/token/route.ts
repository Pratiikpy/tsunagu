import { and, eq, ne } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { pocketRole } from "@/lib/payments";
import { db, encryptToken, gateway, jsonError, log, requireUser } from "@/lib/server";

/**
 * Renew the tenant token of the signed-in person's own pocket (audit 09 P1-6). The pocket signs a
 * fresh RootSigner proof (at most five minutes old); the hub's `lsp_register_tenant` then refreshes
 * that known tenant and keeps all its channels and keys (fiber-lib lsp/service.rs). Only a proof
 * from the root key this person's pocket registered with is accepted, so nobody can take over
 * another pocket's tenant here, and the hub must answer with the same tenant.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { request?: { root_signer_pubkey?: unknown } } | null;
  const reg = body?.request;
  if (!reg || typeof reg.root_signer_pubkey !== "string") return jsonError(400, "Missing registration request");
  const role = pocketRole(request);
  // A closing pocket (lost-phone recovery under way) is renewed through its own recovery route.
  const [pocket] = await db.select({ id: pockets.id, tenantId: pockets.tenantId }).from(pockets)
    .where(and(eq(pockets.userId, user.id), eq(pockets.role, role), eq(pockets.rootSignerPubkey, reg.root_signer_pubkey), ne(pockets.status, "closed")));
  if (!pocket) return jsonError(404, "No pocket with that key");
  try {
    const result = (await gateway.registerTenant(reg)) as { tenant: { tenant_id: string }; access_token: string; expires_at_ms: string | number };
    if (result.tenant.tenant_id !== pocket.tenantId) {
      log.error("pocket_token_tenant_mismatch", { pocketId: pocket.id });
      return jsonError(502, "The hub answered for another pocket. Nothing changed.");
    }
    await db.update(pockets).set({ tokenCiphertext: encryptToken(result.access_token), tokenExpiresAt: new Date(Number(BigInt(result.expires_at_ms))) })
      .where(eq(pockets.id, pocket.id));
    return Response.json(result);
  } catch (e) {
    if (e instanceof HubError) {
      if (/signed_at/.test(e.message)) return jsonError(400, "Your device's clock is off by more than a few minutes. Fix the time and open your pocket again.");
      log.error("pocket_token_renew_failed", { pocketId: pocket.id, error: e.message });
      return jsonError(502, "The hub could not renew your pocket's sign-in. Please try again.");
    }
    throw e;
  }
}

import { and, eq, inArray } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { db, decryptToken, encryptToken, gateway, jsonError, log, requireUser } from "@/lib/server";

type Script = { code_hash: string; hash_type: string; args: string };
const isScript = (s: unknown): s is Script => {
  const v = s as Script | null;
  return !!v && /^0x[0-9a-f]{64}$/.test(v.code_hash) && ["type", "data", "data1", "data2"].includes(v.hash_type) && /^0x([0-9a-f]{2})*$/.test(v.args);
};

/**
 * Lost phone (ADR-14). A new device restored the encrypted kit in recovery-only mode; it sends its
 * tenant registration, signed by the pocket's root key. Only the holder of that key (the passkey
 * that opens the kit) can pass, so a stolen session alone can't close anyone's pocket.
 *
 * First call: record the balance and the destination's capacity, re-register the tenant for a
 * fresh token, and have the hub force-close the channel. Later calls (a reload, another day) only
 * re-register, so the page can keep signing the settlement when the watchtower asks.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { registration?: { root_signer_pubkey?: unknown }; channelId?: unknown; destination?: unknown } | null;
  const reg = body?.registration;
  if (!reg || typeof reg.root_signer_pubkey !== "string" || typeof body?.channelId !== "string" || !/^0x[0-9a-f]{64}$/.test(body.channelId) || !isScript(body.destination)) {
    return jsonError(400, "Missing or malformed recovery request");
  }
  // Found by its root key: once recovery starts the person may already have a new pocket beside it.
  const [pocket] = await db.select().from(pockets).where(and(eq(pockets.userId, user.id), eq(pockets.role, "main"),
    eq(pockets.rootSignerPubkey, reg.root_signer_pubkey), inArray(pockets.status, ["active", "closing"])));
  if (!pocket) return jsonError(404, "This backup doesn't match a pocket on your account");
  const channelId = body.channelId;
  try {
    let recovery = pocket.recovery;
    if (!recovery) {
      // Balance before closing, read with the pocket's current token; the destination's capacity now.
      const view = pocket.tokenCiphertext
        ? ((await gateway.tenant("list_channels", [{}], decryptToken(pocket.tokenCiphertext))) as { channels: Array<{ channel_id: string; local_balance: string; offered_tlc_balance?: string; pending_tlcs?: Array<{ amount: string; expiry: string; status: { Outbound?: unknown } }>; state: { state_name: string } }> })
        : { channels: [] };
      const channel = view.channels.find((c) => c.channel_id === channelId);
      if (!channel) return jsonError(404, "The hub doesn't know this pocket's channel");
      const capacity = (await gateway.ckb("get_cells_capacity", [{ script: body.destination, script_type: "lock" }])) as { capacity: string } | null;
      // Money this pocket had sent into holds (group orders, goals, requests) sits in the channel's
      // offered payments: it comes back on chain after each hold expires, unless the hold was paid.
      const outbound = (channel.pending_tlcs ?? []).filter((t) => t.status.Outbound !== undefined);
      const held = outbound.reduce((sum, t) => sum + BigInt(t.amount), 0n);
      const heldUntil = outbound.reduce((m, t) => Math.max(m, Number(BigInt(t.expiry))), 0);
      recovery = {
        channelId, balance: BigInt(channel.local_balance).toString(), baseline: capacity ? BigInt(capacity.capacity).toString() : "0",
        closedAt: Date.now(), destination: body.destination, held: held.toString(), heldUntil,
      };
    }
    const result = (await gateway.registerTenant(reg)) as { tenant: { tenant_id: string }; access_token: string; expires_at_ms: string };
    if (result.tenant.tenant_id !== pocket.tenantId) return jsonError(403, "This backup belongs to a different pocket");
    await gateway.ensureTenant(result.tenant.tenant_id);
    if (!pocket.recovery) {
      await gateway.forceClose(channelId);
      log.error("pocket_recovery_started", { pocketId: pocket.id, channelId });
    }
    await db.update(pockets).set({
      status: "closing", recovery, tokenCiphertext: encryptToken(result.access_token),
      tokenExpiresAt: new Date(Number(BigInt(result.expires_at_ms))), tenantEvictedAt: null,
    }).where(eq(pockets.id, pocket.id));
    return Response.json({ registration: result, balance: recovery.balance, baseline: recovery.baseline, closedAt: recovery.closedAt, held: recovery.held ?? "0", heldUntil: recovery.heldUntil ?? 0 });
  } catch (e) {
    if (e instanceof HubError) {
      log.error("pocket_recovery_hub_error", { error: e.message });
      return jsonError(502, "The hub couldn't start the recovery. Nothing changed; try again in a minute.");
    }
    throw e;
  }
}

/** Whether this account has a working pocket and whether a recovery is under way. */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  const rows = await db.select({ status: pockets.status, recovery: pockets.recovery }).from(pockets)
    .where(and(eq(pockets.userId, user.id), eq(pockets.role, "main"), inArray(pockets.status, ["active", "closing"])));
  return Response.json({ active: rows.some((r) => r.status === "active"), recovering: rows.some((r) => r.status === "closing" && r.recovery) });
}

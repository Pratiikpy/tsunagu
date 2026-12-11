import { and, desc, eq, inArray } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { HubError } from "@tsunagu/gateway";
import { db, decryptToken, encryptToken, gateway, jsonError, log, pocketSettings, requireUser } from "@/lib/server";
import { capacityAt, tokenAt } from "@/lib/recovery-server";
import { STEP_UP_FRESH_MS } from "@tsunagu/auth";
import { hasStepUp, STEP_UP_NEEDED } from "@/lib/step-up";

type Script = { code_hash: string; hash_type: string; args: string };
const sameScript = (a: Script, b: Script | null) => !!b && a.code_hash === b.code_hash && a.hash_type === b.hash_type && a.args.toLowerCase() === b.args.toLowerCase();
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
 *
 * A pocket with a token channel sends `channels` (every channel in its kit, CKB first): each is
 * closed and recorded with its balance and the destination's starting holding in its own units.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { registration?: { root_signer_pubkey?: unknown }; channelId?: unknown; destination?: unknown; channels?: unknown } | null;
  const reg = body?.registration;
  if (!reg || typeof reg.root_signer_pubkey !== "string" || typeof body?.channelId !== "string" || !/^0x[0-9a-f]{64}$/.test(body.channelId) || !isScript(body.destination)) {
    return jsonError(400, "Missing or malformed recovery request");
  }
  const listed = Array.isArray(body.channels) ? (body.channels as Array<{ channelId?: unknown; destination?: unknown; udtTypeScript?: unknown }>) : [];
  if (listed.length > 2 || listed.some((c) => typeof c.channelId !== "string" || !/^0x[0-9a-f]{64}$/.test(c.channelId) || !isScript(c.destination)
    || !(c.udtTypeScript === null || (isScript(c.udtTypeScript) && sameScript(c.udtTypeScript, pocketSettings.rusd))))) {
    return jsonError(400, "Malformed recovery channels");
  }
  const tokenChannels = listed.filter((c) => c.udtTypeScript !== null);
  // Found by its root key: once recovery starts the person may already have a new pocket beside it.
  const [pocket] = await db.select().from(pockets).where(and(eq(pockets.userId, user.id), eq(pockets.role, "main"),
    eq(pockets.rootSignerPubkey, reg.root_signer_pubkey), inArray(pockets.status, ["active", "closing"])));
  if (!pocket) return jsonError(404, "This backup doesn't match a pocket on your account");
  // Starting a recovery closes the pocket and ends every sign-in it holds: it needs the passkey the
  // recovering page just used to open the backup (a step-up grant, ADR-124), not only a session.
  if (!pocket.recovery && !(await hasStepUp(request, user.id, STEP_UP_FRESH_MS))) return jsonError(403, STEP_UP_NEEDED);
  const channelId = body.channelId;
  try {
    let recovery = pocket.recovery;
    if (!recovery) {
      // Balance before closing, read with the pocket's current token; the destination's capacity now.
      const view = pocket.tokenCiphertext
        ? ((await gateway.tenant("list_channels", [{}], decryptToken(pocket.tokenCiphertext))) as { channels: Array<{ channel_id: string; local_balance: string; offered_tlc_balance?: string; pending_tlcs?: Array<{ amount: string; expiry: string; status: { Outbound?: unknown } }>; state: { state_name: string } }> })
        : { channels: [] };
      const channel = view.channels.find((c) => c.channel_id === channelId);
      if (!channel && !tokenChannels.length) return jsonError(404, "The hub doesn't know this pocket's channel");
      const capacity = (await gateway.ckb("get_cells_capacity", [{ script: body.destination, script_type: "lock" }])) as { capacity: string } | null;
      // Money this pocket had sent into holds (group orders, goals, requests) sits in the channel's
      // offered payments: it comes back on chain after each hold expires, unless the hold was paid.
      // Fiber's local_balance still includes those offered payments until one is paid (fiber-lib
      // v0.11.0-rc2 channel.rs: to_local_amount drops only when an offered TLC is removed as
      // fulfilled), so the free balance is local_balance less what is held. Recorded that way, the
      // screen never counts held money twice, and a hold that was paid onward is not expected back
      // (the recovery finishes when the settlement is complete on chain, @tsunagu/core recoveryOutcome).
      const holds = (ch: (typeof view.channels)[number] | undefined) => {
        const outbound = (ch?.pending_tlcs ?? []).filter((t) => t.status.Outbound !== undefined);
        const held = outbound.reduce((sum, t) => sum + BigInt(t.amount), 0n);
        const local = ch ? BigInt(ch.local_balance) : 0n;
        return { held, free: local > held ? local - held : 0n, heldUntil: outbound.reduce((m, t) => Math.max(m, Number(BigInt(t.expiry))), 0) };
      };
      const { held, free, heldUntil: ckbHeldUntil } = holds(channel);
      // With a token channel, each channel is tracked in its own units; the CKB channel's arrival
      // counts plain CKB only, so the token payout's cell isn't mistaken for CKB coming back.
      // A channel the kit still lists but that is no longer open (its money was taken out) has
      // nothing to recover: it is recorded as done and not closed again.
      const channels = tokenChannels.length ? await Promise.all(listed.map(async (c) => {
        const ch = view.channels.find((x) => x.channel_id === c.channelId);
        const dest = c.destination as Script;
        const udt = (c.udtTypeScript ?? null) as Script | null;
        const baseline = udt ? await tokenAt(dest, udt as Parameters<typeof tokenAt>[1]) : await capacityAt(dest, true);
        // Each channel's own holds, in its own units: RUSD sent into a RUSD group order comes back
        // (or is paid out) on the same terms as CKB.
        const h = holds(ch);
        return { channelId: c.channelId as string, destination: dest, udtTypeScript: udt, balance: h.free.toString(), baseline: baseline.toString(), held: h.held.toString(), heldUntil: h.heldUntil, ...(ch ? {} : { done: true }) };
      })) : undefined;
      // Fiber releases a closed channel's balance only after its own holds, so the latest one decides when.
      const heldUntil = Math.max(ckbHeldUntil, ...(channels ?? []).map((c) => c.heldUntil));
      if (channels && channels.every((c) => c.done)) return jsonError(404, "The hub doesn't know this pocket's channels");
      recovery = {
        channelId, balance: free.toString(), baseline: capacity ? BigInt(capacity.capacity).toString() : "0",
        closedAt: Date.now(), destination: body.destination, held: held.toString(), heldUntil, ...(channels ? { channels } : {}),
      };
    }
    // The lost device's tokens end here, before this page's registration, whose token is of the new
    // epoch and so outlives the revocation (audit 06, L6; Fiber revokes by epoch, never one token).
    // A hub that can't revoke doesn't block getting the money home: it is logged and the recovery goes on.
    if (!pocket.recovery) {
      await gateway.revokeTenantTokens(pocket.tenantId).catch((e: unknown) => log.error("pocket_recovery_revoke_failed", { pocketId: pocket.id, error: String(e) }));
    }
    const result = (await gateway.registerTenant(reg)) as { tenant: { tenant_id: string }; access_token: string; expires_at_ms: string };
    if (result.tenant.tenant_id !== pocket.tenantId) return jsonError(403, "This backup belongs to a different pocket");
    await gateway.ensureTenant(result.tenant.tenant_id);
    if (!pocket.recovery) {
      for (const id of recovery.channels?.filter((c) => !c.done).map((c) => c.channelId) ?? [channelId]) await gateway.forceClose(id);
      log.error("pocket_recovery_started", { pocketId: pocket.id, channelId, channels: recovery.channels?.length ?? 1 });
    }
    await db.update(pockets).set({
      status: "closing", recovery, tokenCiphertext: encryptToken(result.access_token),
      tokenExpiresAt: new Date(Number(BigInt(result.expires_at_ms))), tenantEvictedAt: null,
    }).where(eq(pockets.id, pocket.id));
    return Response.json({
      registration: result, balance: recovery.balance, baseline: recovery.baseline, closedAt: recovery.closedAt, held: recovery.held ?? "0", heldUntil: recovery.heldUntil ?? 0,
      ...(recovery.channels ? { channels: recovery.channels.map((c) => ({ channelId: c.channelId, balance: c.balance, baseline: c.baseline, held: c.held ?? "0", heldUntil: c.heldUntil ?? 0 })) } : {}),
    });
  } catch (e) {
    if (e instanceof HubError) {
      log.error("pocket_recovery_hub_error", { error: e.message });
      return jsonError(502, "The hub couldn't start the recovery. Nothing changed; try again in a minute.");
    }
    throw e;
  }
}

/**
 * Whether this account has a working pocket and whether a recovery is under way. With `?tenant=`,
 * also what became of the pocket a device holds (`device`): "active" while it is the account's
 * working pocket; "recovering" or "recovered" once it was closed from another device with the
 * backup; "closed" when it was closed otherwise; "unknown" when it isn't this account's.
 */
export async function GET(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const rows = await db.select({ status: pockets.status, recovery: pockets.recovery }).from(pockets)
    .where(and(eq(pockets.userId, user.id), eq(pockets.role, "main"), inArray(pockets.status, ["active", "closing"])));
  const tenant = new URL(request.url).searchParams.get("tenant");
  let device: "active" | "recovering" | "recovered" | "closed" | "unknown" | undefined;
  if (tenant) {
    const [own] = await db.select({ status: pockets.status, recovery: pockets.recovery }).from(pockets)
      .where(and(eq(pockets.userId, user.id), eq(pockets.role, "main"), eq(pockets.tenantId, tenant))).orderBy(desc(pockets.createdAt)).limit(1);
    device = !own ? "unknown" : own.status === "active" ? "active" : own.recovery ? (own.status === "closing" ? "recovering" : "recovered") : "closed";
  }
  return Response.json({ active: rows.some((r) => r.status === "active"), recovering: rows.some((r) => r.status === "closing" && r.recovery), ...(device ? { device } : {}) });
}

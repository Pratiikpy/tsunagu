import "server-only";
import { and, eq } from "drizzle-orm";
import { pockets } from "@tsunagu/db";
import { db, gateway, log, pocketSettings, type ChainScript } from "./server";

/**
 * The hub's own tokens on each pocket's token channel (PLAN Phase 9.2, like ADR-23's CKB side).
 *
 * Fiber auto-accepts a token channel with nothing on the acceptor's side (fiber-lib
 * `fiber/network.rs`, ChannelInitializationV2: `funding_amount: 0` for a UDT), so a pocket whose
 * opening the hub auto-accepted could never receive. The hub is therefore configured with no
 * `auto_accept_amount` for the token: the opening waits in its pending list, and this accepts it
 * with `accept_channel` and HUB_POCKET_TOKEN_CONTRIBUTION of the hub's tokens. The hosted opening
 * call waits for that (it is owned by Fiber's actor and resumes when retried), so the acceptance
 * runs beside the pocket's own opening call.
 */

/** Token base units the hub adds to each pocket token channel (0 turns the contribution off). */
export function hubTokenContribution(): bigint {
  const raw = process.env.HUB_POCKET_TOKEN_CONTRIBUTION?.trim();
  if (!raw) return 0n;
  if (!/^\d+$/.test(raw)) throw new Error("HUB_POCKET_TOKEN_CONTRIBUTION must be a whole number of token base units");
  return BigInt(raw);
}

/** How long to look for the pending opening: the hub's own opening call gives up after 30 s. */
const LOOK_MS = 28_000;
const POLL_MS = 400;

interface PendingChannel {
  channel_id: string;
  pubkey: string;
  is_acceptor: boolean;
  funding_udt_type_script?: ChainScript | null;
  remote_balance: string;
  local_balance: string;
  state: { state_name: string };
}

const sameScript = (a: ChainScript | null | undefined, b: ChainScript | null | undefined) =>
  !!a && !!b && a.code_hash.toLowerCase() === b.code_hash.toLowerCase() && a.hash_type.toLowerCase() === b.hash_type.toLowerCase() && a.args.toLowerCase() === b.args.toLowerCase();

/** The opening this pocket started: inbound to the hub, from the pocket's key, in the token, for its amount. */
export function findOpening(pending: readonly PendingChannel[], tenantPubkey: string, script: ChainScript, amount: bigint): PendingChannel | null {
  return pending.find((c) => c.is_acceptor && c.state.state_name === "NegotiatingFunding" && BigInt(c.local_balance) === 0n
    && c.pubkey.toLowerCase() === tenantPubkey.toLowerCase() && sameScript(c.funding_udt_type_script, script) && BigInt(c.remote_balance) === amount) ?? null;
}

/**
 * Called when a signed-in user's pocket asks the hub to open a channel. For a token opening, find
 * it among the hub's pending channels and accept it with the hub's contribution. Returns the
 * accepted temporary channel id, or null when there was nothing to accept (not a token opening, an
 * opening that is already past acceptance, or a resend of one already accepted).
 */
export async function acceptTokenOpening(userId: string, role: "main" | "helper", request: unknown): Promise<string | null> {
  const r = request as { funding_udt_type_script?: ChainScript; funding_amount?: string } | null;
  const script = r?.funding_udt_type_script;
  if (!script || typeof r?.funding_amount !== "string") return null;
  if (!pocketSettings.rusd || !sameScript(script, pocketSettings.rusd)) return null; // the hub refuses other tokens itself
  const contribution = hubTokenContribution();
  if (contribution === 0n) log.error("token_opening_unfunded", { reason: "HUB_POCKET_TOKEN_CONTRIBUTION is 0: the pocket can pay but not receive" });
  const amount = BigInt(r.funding_amount);
  const [pocket] = await db.select({ tenantId: pockets.tenantId }).from(pockets)
    .where(and(eq(pockets.userId, userId), eq(pockets.role, role), eq(pockets.status, "active")));
  if (!pocket) return null;
  const { invoice_pubkey: tenantPubkey } = await gateway.tenantStatus(pocket.tenantId);
  const deadline = Date.now() + LOOK_MS;
  while (Date.now() < deadline) {
    const { channels } = (await gateway.pendingChannels()) as { channels: PendingChannel[] };
    const opening = findOpening(channels, tenantPubkey, script, amount);
    if (opening) {
      try {
        await gateway.acceptChannel(opening.channel_id, contribution);
      } catch (e) {
        if (contribution === 0n) throw e;
        // The hub could not put its tokens in (its wallet ran low): still open the pocket, so the
        // person can pay with it, and say so loudly; it can receive once the hub is topped up and
        // the pocket reopened.
        log.error("token_opening_contribution_failed", { temporaryChannelId: opening.channel_id, contribution: contribution.toString(), error: String(e) });
        await gateway.acceptChannel(opening.channel_id, 0n);
      }
      return opening.channel_id;
    }
    await new Promise((res) => setTimeout(res, POLL_MS));
  }
  // Not found in time: the opening was already accepted (a resend), or it never reached the hub's
  // pending list while we looked. Logged with what was seen, so a stalled RUSD pocket can be traced.
  const { channels } = (await gateway.pendingChannels().catch(() => ({ channels: [] }))) as { channels: PendingChannel[] };
  const mine = channels.filter((c) => c.pubkey.toLowerCase() === tenantPubkey.toLowerCase());
  log.error("token_opening_not_found", {
    tenantPubkey, amount: amount.toString(), lookedMs: LOOK_MS,
    seen: mine.map((c) => ({ id: c.channel_id, state: c.state.state_name, acceptor: c.is_acceptor, local: c.local_balance, remote: c.remote_balance, token: Boolean(c.funding_udt_type_script) })),
  });
  return null;
}

import "server-only";
import { and, eq, ne } from "drizzle-orm";
import { blocks, pockets } from "@tsunagu/db";
import { hubCkbContribution, hubLiquidityLimits, type PocketUse } from "@tsunagu/core";
import { db, gateway, log } from "./server";

/**
 * The hub accepts each pocket's CKB opening itself, with a contribution that fits what the pocket is
 * for (audit 09 P2-5, ADR-156; @tsunagu/core hub-liquidity). This needs the hub started with
 * auto-accept off (`--fiber-auto-accept-channel-ckb-funding-amount 0`, deploy/hub/entrypoint.sh):
 * an opening then waits in the hub's pending list until this accepts it, exactly as token openings
 * do (lib/token-accept.ts). A hub still auto-accepting has already accepted the opening with its
 * fixed amount; nothing is found pending and this does nothing.
 */

/** How long to look for the pending opening: the hub's own opening call gives up after 30 s. */
const LOOK_MS = 28_000;
const POLL_MS = 400;

interface PendingChannel {
  channel_id: string;
  pubkey: string;
  is_acceptor: boolean;
  funding_udt_type_script?: unknown;
  remote_balance: string;
  local_balance: string;
  state: { state_name: string };
}

/** This pocket's CKB opening, inbound to the hub, not yet accepted, for exactly its amount. */
export function findCkbOpening(pending: readonly PendingChannel[], tenantPubkey: string, amount: bigint): PendingChannel | null {
  return pending.find((c) => c.is_acceptor && c.state.state_name === "NegotiatingFunding" && BigInt(c.local_balance) === 0n && !c.funding_udt_type_script
    && c.pubkey.toLowerCase() === tenantPubkey.toLowerCase() && BigInt(c.remote_balance) === amount) ?? null;
}

/** A creator is anyone with something on her page; her helper receives for her. Everyone else pays. */
async function pocketUse(userId: string, role: "main" | "helper"): Promise<PocketUse> {
  if (role === "helper") return "helper";
  const [block] = await db.select({ id: blocks.id }).from(blocks).where(and(eq(blocks.userId, userId), ne(blocks.status, "archived"))).limit(1);
  return block ? "creator" : "fan";
}

export async function acceptCkbOpening(userId: string, role: "main" | "helper", request: unknown): Promise<string | null> {
  const r = request as { funding_udt_type_script?: unknown; funding_amount?: unknown } | null;
  if (!r || r.funding_udt_type_script || typeof r.funding_amount !== "string") return null;
  const amount = BigInt(r.funding_amount);
  const [pocket] = await db.select({ tenantId: pockets.tenantId }).from(pockets).where(and(eq(pockets.userId, userId), eq(pockets.role, role), eq(pockets.status, "active")));
  if (!pocket) return null;
  const tenantPubkey = (await gateway.tenantStatus(pocket.tenantId)).invoice_pubkey;
  const use = await pocketUse(userId, role);
  const contribution = hubCkbContribution(use, amount, hubLiquidityLimits(process.env));
  const deadline = Date.now() + LOOK_MS;
  while (Date.now() < deadline) {
    const { channels } = (await gateway.pendingChannels()) as { channels: PendingChannel[] };
    const opening = findCkbOpening(channels, tenantPubkey, amount);
    if (opening) {
      try {
        await gateway.acceptChannel(opening.channel_id, contribution);
      } catch (e) {
        // The hub's wallet couldn't cover it: open the pocket anyway, so it can pay, and say so.
        log.error("ckb_opening_contribution_failed", { use, contribution: contribution.toString(), error: String(e) });
        await gateway.acceptChannel(opening.channel_id, 0n);
      }
      return opening.channel_id;
    }
    await new Promise((res) => setTimeout(res, POLL_MS));
  }
  return null;
}

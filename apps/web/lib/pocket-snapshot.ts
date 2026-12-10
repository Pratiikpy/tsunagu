import "server-only";
import { activePocket } from "@/lib/payments";
import { decryptToken, gateway, pocketSettings } from "@/lib/server";

interface Script { code_hash: string; hash_type: string; args: string }
interface HubChannel {
  local_balance: string; offered_tlc_balance: string; received_tlc_balance: string;
  state?: { state_name?: string }; funding_udt_type_script?: Script | null;
}

/** The pocket's own rule (@tsunagu/pocket displayedBalance): spendable is local less outgoing in flight. */
function balanceOf(c: HubChannel): { spendable: string; held: string } {
  const local = BigInt(c.local_balance);
  const out = BigInt(c.offered_tlc_balance);
  return { spendable: (local > out ? local - out : 0n).toString(), held: BigInt(c.received_tlc_balance).toString() };
}

/** What the pocket last held, per asset, as the hub sees its channels: spendable and held. */
export interface LastKnown {
  ckb: { spendable: string; held: string } | null;
  rusd: { spendable: string; held: string } | null;
  wbtc: { spendable: string; held: string } | null;
}

export interface PocketSnapshot {
  /** A live channel exists (no wallet needed to open it), none, or unknown (null: the hub didn't say). */
  hasChannel: boolean | null;
  /** The balance to show before the pocket is opened; null when it can't be told. */
  lastKnown: LastKnown | null;
}

const same = (a: Script | null | undefined, b: Script | null | undefined) =>
  Boolean(a && b && a.code_hash === b.code_hash && a.hash_type === b.hash_type && a.args === b.args);

const live = (c: HubChannel) => c.state?.state_name !== "Closed" && c.state?.state_name !== "ShuttingDown";

/**
 * The person's pocket as the hub keeps it, read with their own tenant token: whether a channel is
 * open, and what it last held (visual audit P1 #4: the pocket showed no number until opened). This
 * is the same read the pocket screen already made to tell an open pocket from a closed one; it
 * reads the hub's records and never starts the pocket's runtime. Money that arrived for an away
 * creator and waits at the hub is not in it: that shows as waiting, on Home and Money.
 */
export async function pocketSnapshot(userId: string): Promise<PocketSnapshot> {
  const pocket = await activePocket(userId);
  if (!pocket?.tokenCiphertext) return { hasChannel: false, lastKnown: null };
  try {
    const r = (await gateway.tenant("list_channels", [{}], decryptToken(pocket.tokenCiphertext))) as { channels?: HubChannel[] };
    const open = (r.channels ?? []).filter(live);
    const of = (match: (c: HubChannel) => boolean) => {
      const c = open.find(match);
      return c ? balanceOf(c) : null;
    };
    const rusd = pocketSettings.rusd;
    const wbtc = pocketSettings.wbtc;
    return {
      hasChannel: open.length > 0,
      lastKnown: open.length === 0 ? null : {
        ckb: of((c) => !c.funding_udt_type_script),
        rusd: rusd ? of((c) => same(c.funding_udt_type_script, rusd as Script)) : null,
        wbtc: wbtc ? of((c) => same(c.funding_udt_type_script, wbtc as Script)) : null,
      },
    };
  } catch {
    return { hasChannel: null, lastKnown: null };
  }
}

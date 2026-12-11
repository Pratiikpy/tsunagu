import "server-only";
import { createUserLimiter } from "./user-limiter";

/**
 * Chain reads per signed-in person (audit 06, L5): the pocket's own reads through /api/hub/ckb,
 * the wallet's through /api/ckb-rpc (each request of a batch counts) and the reserve sweep's input
 * checks. A pocket's serving loop and its wallet use a few dozen a minute; this is far above that and
 * far below what would load the CKB node. One server process keeps the counts.
 */
export const CHAIN_READS_PER_MINUTE = 1200;
const chainReads = createUserLimiter(CHAIN_READS_PER_MINUTE, 60_000);

/** Whether this person may make `n` more chain reads now; counts them when they may. */
export function chainReadsAllowed(userId: string, n = 1): boolean {
  return chainReads.take(userId, n, Date.now());
}

/**
 * The hub gateway (ARCHITECTURE §3, LLD §4). The only code that talks to the Fiber hub.
 *
 * - Browsers may call a fixed allowlist of tenant methods with their own tenant token. The
 *   gateway forwards the token; it never adds the operator credential to a browser call.
 * - Operator methods exist only as named server functions, never as a passthrough.
 * - The CKB passthrough is read-only in production; chain-mining methods exist only on the
 *   development chain.
 * - Transient hub authorization timeouts are retried with backoff (observed in T-16, T-7).
 */

export const TENANT_METHODS: ReadonlySet<string> = new Set([
  "list_channels", "new_invoice", "get_invoice", "open_channel_with_external_funding",
  "get_channel_signing_status", "submit_channel_signature", "submit_signed_funding_tx",
  "get_watchtower_signing_status", "submit_watchtower_signature", "list_payments",
  "settle_invoice", "cancel_invoice", "send_payment", "get_payment", "shutdown_channel",
]);

const CKB_READ_METHODS = ["get_live_cell", "get_transaction", "get_header", "get_header_by_number", "get_block_by_number",
  "get_tip_header", "get_tip_block_number", "get_block_median_time", "get_cells_capacity",
  // Indexer reads a CKB wallet makes for its balance and its spendable cells.
  "get_cells", "get_transactions", "get_fee_rate_statistics"];
const CKB_DEV_METHODS = ["generate_epochs", "generate_block"];
const CKB_READ_RETRIES = 3;

export interface HubConfig {
  /** The hub's private RPC endpoint (never exposed to browsers). */
  readonly hubRpcUrl: string;
  /** The hub operator's credential. Server-side only. */
  readonly operatorToken: string;
  /** The independent CKB node the pockets verify against. */
  readonly ckbRpcUrl: string;
  /** Development chain: allows chain-mining methods. */
  readonly devChain: boolean;
  readonly timeoutMs?: number;
  /** Wait between resends of an interrupted opening (tests shorten it). */
  readonly resumeWaitMs?: number;
  /** How long one request may keep resending an interrupted opening (tests shorten it). */
  readonly resumeBudgetMs?: number;
  readonly fetchImpl?: typeof fetch;
  /**
   * Development chain only: Fiber's fixture node, which funds channels so a pocket can be
   * opened without a real wallet. Refused unless `devChain` is true.
   */
  readonly devFixtureRpcUrl?: string;
  /** Development chain only: the fixture node's published test funding key (Fiber's e2e env). */
  readonly devFixtureFundingKey?: string;
  /**
   * Called when the hub refuses to put a tenant's runtime to sleep (it has unfinished hosted
   * deliveries). An away payee's runtime then stays awake, and a delivery dispatched to it while its
   * signer is offline waits for the payee or the payer's lock time instead of its buffer deadline
   * (ADR-99, ADR-157). Callers swallow the error; this makes every such case visible.
   */
  readonly onEvictRefused?: (tenantId: string, message: string) => void;
}

export class HubError extends Error {
  /**
   * Recognise a HubError by its name, not its class identity: the Next.js build can place this
   * package in more than one chunk, and a plain instanceof then misses errors from the other copy
   * (observed: a hub refusal escaped a route's catch as a 500).
   */
  static override [Symbol.hasInstance](value: unknown): boolean {
    return value instanceof Error && value.name === "HubError";
  }

  constructor(public readonly code: number | "not_allowed" | "timeout" | "http" | "bad_response", message: string) {
    super(message);
    this.name = "HubError";
  }
}

/**
 * The one hub refusal that is safe to resend: Biscuit authorization timed out before the call ran
 * (fiber-lib rpc/middleware.rs). Matched exactly, so a timeout after a write executed is never replayed.
 */
const TRANSIENT = /Biscuit authorization timed out/i;
/** Tenant methods that only read: a network failure or a garbled answer is safe to retry. */
const TENANT_READS: ReadonlySet<string> = new Set(["list_channels", "get_invoice", "get_channel_signing_status", "get_watchtower_signing_status", "list_payments", "get_payment"]);
const READ_RETRIES = 3;
const OPENING_RESUME_TRIES = 6;
const OPENING_RESUME_WAIT_MS = 3_000;
/**
 * One request resends an interrupted opening for at most this long (the hub's own call lasts 30 s,
 * so about two sends), then answers the pocket, which resends within its own time budget
 * (@tsunagu/pocket host.ts). Without a bound here the two loops multiplied to over twenty minutes.
 */
const OPENING_RESUME_BUDGET_MS = 60_000;
/**
 * Writes the hub completes against the chain: building a funding transaction collects coins from
 * a public CKB RPC, which took over 20 s on testnet (6 Dec). Writes are never retried, so cutting
 * one short only invites the pocket to start a second; these get two minutes.
 */
const SLOW_WRITES: ReadonlySet<string> = new Set(["open_channel_with_external_funding", "submit_signed_funding_tx", "shutdown_channel"]);
export const SLOW_WRITE_TIMEOUT_MS = 120_000;

/**
 * The hub refused the caller's tenant token itself (expired, revoked or malformed), as opposed to
 * a Biscuit check that ran out of time or limits (fiber-lib rpc/middleware.rs: those carry a reason
 * after "Unauthorized:"). Only a refused token is cured by renewing it.
 */
export function isTokenRefusal(message: string): boolean {
  return /unauthori[sz]ed/i.test(message) && !/timed out|too many facts|iteration limit|unexpected query results/i.test(message);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** How long one read of every hub channel serves hubChannelState (audit 06, L5). */
export const HUB_CHANNELS_CACHE_MS = 5_000;
/** The most rows one indexer page may ask for (`get_cells`, `get_transactions`); pockets ask 100 at most. */
export const MAX_INDEXER_PAGE = 1000;

/**
 * An indexer page request with its size capped (audit 06, L5): the third parameter of `get_cells` and
 * `get_transactions` is the page size, and a caller could otherwise ask the CKB node for any number.
 */
export function boundedIndexerParams(method: string, params: unknown[]): unknown[] {
  if (method !== "get_cells" && method !== "get_transactions") return params;
  const raw = params[2];
  const n = typeof raw === "string" && /^0x[0-9a-f]+$/i.test(raw) ? BigInt(raw) : typeof raw === "number" ? BigInt(Math.max(0, Math.floor(raw))) : null;
  if (n === null || n <= BigInt(MAX_INDEXER_PAGE)) return params;
  const out = [...params];
  out[2] = `0x${MAX_INDEXER_PAGE.toString(16)}`;
  return out;
}

export function createGateway(config: HubConfig) {
  const fetchImpl = config.fetchImpl ?? fetch;
  let allChannels: { at: number; read: Promise<{ channels?: Array<{ channel_id: string; state?: { state_name?: string } }> } | null> } | null = null;
  const timeoutMs = config.timeoutMs ?? 20_000;
  const ckbMethods = new Set([...CKB_READ_METHODS, ...(config.devChain ? CKB_DEV_METHODS : [])]);

  /** Retry a read on a network failure, an HTTP error or a garbled answer; never a refusal. */
  async function withReadRetries<T>(read: () => Promise<T>, retries = READ_RETRIES): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await read();
      } catch (e) {
        const retryable = e instanceof HubError && (e.code === "timeout" || e.code === "http" || e.code === "bad_response");
        if (!retryable || attempt >= retries) throw e;
        await sleep(400 * 2 ** attempt);
      }
    }
  }

  /**
   * The hub answers "tenant opening interrupted; retry the same request" when its internal call
   * times out while the opening carries on (Fiber's actor owns it durably, fiber-lib rpc/channel.rs).
   * Resending the identical request resumes it, so it is resent here, a few times, rather than
   * surfacing an error the pocket would then have to retry.
   */
  async function withOpeningResume<T>(send: () => Promise<T>): Promise<T> {
    const start = Date.now();
    const waitMs = config.resumeWaitMs ?? OPENING_RESUME_WAIT_MS;
    const budgetMs = config.resumeBudgetMs ?? OPENING_RESUME_BUDGET_MS;
    for (let attempt = 1; ; attempt++) {
      try {
        return await send();
      } catch (e) {
        if (!(e instanceof HubError) || !/retry the same request/i.test(e.message)) throw e;
        if (attempt >= OPENING_RESUME_TRIES || Date.now() - start + waitMs >= budgetMs) throw e;
        await sleep(waitMs);
      }
    }
  }

  // `party` names who failed in the error, so an operator chases the right process (QA area F, finding 12).
  async function rpc(url: string, method: string, params: unknown[], token?: string, party: "hub" | "CKB node" = "hub"): Promise<unknown> {
    const limit = SLOW_WRITES.has(method) ? Math.max(timeoutMs, SLOW_WRITE_TIMEOUT_MS) : timeoutMs;
    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), limit);
      let res: Response;
      try {
        res = await fetchImpl(url, {
          method: "POST",
          headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
          signal: controller.signal,
        });
      } catch (e) {
        throw new HubError("timeout", e instanceof Error && e.name === "AbortError" ? `${method} timed out` : `${method}: ${party} unreachable`);
      } finally {
        clearTimeout(timer);
      }
      const body = (await res.json().catch(() => null)) as { result?: unknown; error?: { code?: number; message?: string } } | null;
      if (!body) throw new HubError(res.ok ? "bad_response" : "http", `${method}: HTTP ${res.status}`);
      if (body.error) {
        const message = body.error.message ?? `${party} error`;
        if (attempt < 4 && TRANSIENT.test(message)) {
          await sleep(250 * 2 ** attempt);
          continue;
        }
        throw new HubError(body.error.code ?? -1, `${method}: ${message}`);
      }
      return body.result;
    }
  }

  return {
    /** Browser passthrough: allowlisted tenant methods with the caller's own tenant token. */
    async tenant(method: string, params: unknown[], tenantToken: string): Promise<unknown> {
      if (!TENANT_METHODS.has(method)) throw new HubError("not_allowed", `${method} is not available`);
      if (!tenantToken) throw new HubError("not_allowed", "missing tenant token");
      if (method === "open_channel_with_external_funding") return withOpeningResume(() => rpc(config.hubRpcUrl, method, params, tenantToken));
      if (!TENANT_READS.has(method)) return rpc(config.hubRpcUrl, method, params, tenantToken);
      return withReadRetries(() => rpc(config.hubRpcUrl, method, params, tenantToken));
    },
    /** The pocket's independent chain source (read-only in production). */
    async ckb(method: string, params: unknown[]): Promise<unknown> {
      if (!ckbMethods.has(method)) throw new HubError("not_allowed", `${method} is not available`);
      // Chain reads change nothing, so a network failure or a garbled answer from a public CKB RPC
      // (seen on testnet) is retried before it reaches the pocket.
      const bounded = boundedIndexerParams(method, params);
      return withReadRetries(() => rpc(config.ckbRpcUrl, method, bounded, undefined, "CKB node"), CKB_READ_RETRIES);
    },
    // ---- Operator functions: named, server-only, never a passthrough. ----
    registerTenant: (request: unknown) => rpc(config.hubRpcUrl, "lsp_register_tenant", [request], config.operatorToken),
    /**
     * End every token the tenant holds now (Fiber advances its token epoch; tokens carry the epoch).
     * A registration made after this gets a token of the new epoch, so revoke first, then register
     * (audit 06, L6).
     */
    revokeTenantTokens: (tenantId: string) => rpc(config.hubRpcUrl, "lsp_revoke_tenant_tokens", [{ tenant_id: tenantId }], config.operatorToken) as Promise<{ tenant_id: string; token_epoch: number }>,
    ensureTenant: (tenantId: string) => rpc(config.hubRpcUrl, "lsp_ensure_tenant", [{ tenant_id: tenantId }], config.operatorToken),
    evictTenant: (tenantId: string) => rpc(config.hubRpcUrl, "lsp_evict_tenant", [{ tenant_id: tenantId }], config.operatorToken).catch((e: unknown) => {
      if (e instanceof HubError && /unfinished hosted payment deliveries/i.test(e.message)) config.onEvictRefused?.(tenantId, e.message);
      throw e;
    }),
    paymentDelivery: (paymentHash: string) => rpc(config.hubRpcUrl, "lsp_get_payment_delivery", [{ payment_hash: paymentHash }], config.operatorToken),
    hubStatus: () => rpc(config.hubRpcUrl, "lsp_get_status", [], config.operatorToken),
    /**
     * Lost phone (ADR-14): the hub closes a pocket's channel on chain without the pocket's
     * signature. Its money goes to the pocket's own address, claimed by the recovery kit.
     */
    forceClose: (channelId: string) => rpc(config.hubRpcUrl, "shutdown_channel", [{ channel_id: channelId, force: true }], config.operatorToken),
    /** The hub's own node: its id and the lock its on-chain funds sit under. */
    hubNodeInfo: () => rpc(config.hubRpcUrl, "node_info", [], config.operatorToken) as Promise<{ pubkey: string; default_funding_lock_script: { code_hash: string; hash_type: string; args: string } }>,
    /** Every tenant the hub knows, with its runtime status ("active" while its runtime is awake). */
    listTenants: () => rpc(config.hubRpcUrl, "lsp_list_tenants", [{}], config.operatorToken) as Promise<{ tenants: Array<{ tenant_id: string; runtime_status: string }> }>,
    /** Read-only: the hub's open channels with one peer (a tenant's `invoice_pubkey`), any state but closed. */
    peerChannels: (pubkey: string) => rpc(config.hubRpcUrl, "list_channels", [{ pubkey }], config.operatorToken),
    /** Read-only: the hub's own record of one channel, closed ones included (null when unknown). */
    hubChannelState: async (channelId: string): Promise<string | null> => {
      // Every channel the hub ever had, read once per HUB_CHANNELS_CACHE_MS however many pockets ask
      // (audit 06, L5): a person polling their own channel can't make the hub list them all each time.
      const now = Date.now();
      if (!allChannels || now - allChannels.at >= HUB_CHANNELS_CACHE_MS) {
        const read = rpc(config.hubRpcUrl, "list_channels", [{ include_closed: true }], config.operatorToken) as Promise<{ channels?: Array<{ channel_id: string; state?: { state_name?: string } }> } | null>;
        allChannels = { at: now, read };
        read.catch(() => { if (allChannels?.read === read) allChannels = null; });
      }
      const r = await allChannels.read;
      return r?.channels?.find((c) => c.channel_id === channelId)?.state?.state_name ?? null;
    },
    /** Read-only: the hub's openings still in progress or failed, with Fiber's failure detail. */
    pendingChannels: () => rpc(config.hubRpcUrl, "list_channels", [{ only_pending: true }], config.operatorToken),
    /**
     * Accept an inbound channel the hub did not auto-accept, putting `fundingAmount` of the
     * channel's own asset on the hub's side: used for pocket token channels, which Fiber would
     * otherwise auto-accept with nothing on the hub's side (fiber-lib network.rs).
     */
    acceptChannel: (temporaryChannelId: string, fundingAmount: bigint) =>
      rpc(config.hubRpcUrl, "accept_channel", [{ temporary_channel_id: temporaryChannelId, funding_amount: `0x${fundingAmount.toString(16)}` }], config.operatorToken) as Promise<{ channel_id: string }>,
    /** The tenant's status, starting it if cold; `invoice_pubkey` is the key its channels open from. */
    tenantStatus: (tenantId: string) => rpc(config.hubRpcUrl, "lsp_ensure_tenant", [{ tenant_id: tenantId }], config.operatorToken) as Promise<{ tenant_id: string; invoice_pubkey: string }>,
    /**
     * Broadcast a transaction someone already signed (a pocket returning its fee reserve). It moves
     * only what its own signatures unlock; the node checks it fully before relaying it.
     */
    sendTransaction: (tx: unknown) => rpc(config.ckbRpcUrl, "send_transaction", [tx, "passthrough"]) as Promise<string>,
    /** Development chain only: the fixture node's funding signer and its lock script. */
    dev: config.devChain && config.devFixtureRpcUrl
      ? {
          nodeInfo: () => rpc(config.devFixtureRpcUrl as string, "node_info", []),
          signFunding: (unsignedFundingTx: unknown) =>
            rpc(config.devFixtureRpcUrl as string, "sign_external_funding_tx", [
              { unsigned_funding_tx: unsignedFundingTx, private_key: config.devFixtureFundingKey },
            ]),
        }
      : null,
  };
}

export type Gateway = ReturnType<typeof createGateway>;

"use client";

import { POCKET_INTEGRITY } from "./pocket-integrity";
import type { FundingSource, WalletNetwork } from "./wallet";
import { deviceKitKey } from "./device-kit";
import { crossCheckedCkb, devTokenAsset, installHost, KIT_PRF_SALT, KitVersionAhead, kitKeyFromPrf, networkProfile, openSignerStore, Pocket, sameScript, TenantTokenExpired, TESTNET_RUSD, type AssetChoice, type PayOutcome, type PocketApi, type PocketAsset, type RequestTerms, type Script, type WasmModule } from "@tsunagu/pocket";
import { formatAmount, pocketFundingRefusal, type AssetId } from "@tsunagu/core";
import { PersonError } from "./person-error";

export interface PocketSettings {
  lspNodeId: string; platformFeeBasisPoints: number; devChain: boolean; network: WalletNetwork;
  /** A test wallet the browser may sign with: the dev chain's, or QA keys on testnet (QA_WALLET_KEYS). */
  testWallet: boolean;
  /** RUSD's type script on this network, or null where RUSD isn't available. */
  rusd: Script | null;
  /** wBTC's type script (Lightning payments, PLAN 10.1), or null where Lightning isn't set up. */
  wbtc?: Script | null;
}

/** What each pocket token is called on its channel record (the name the pocket opened it under). */
const TOKEN_NAMES = { rusd: "RUSD", wbtc: "wBTC" } as const;

/**
 * The token the pocket holds wBTC in, for Lightning payments (PLAN 10.1): on the dev chain the XUDT
 * instance the server names. On testnet no wBTC is pinned in the pocket package yet (gate b, NOT
 * VERIFIED), so it is off there rather than trusted from the server alone.
 */
export function wbtcAsset(settings: PocketSettings): PocketAsset | null {
  if (!settings.wbtc || settings.network !== "dev") return null;
  try { return devTokenAsset(settings.wbtc, TOKEN_NAMES.wbtc); } catch { return null; }
}

/**
 * The token the pocket holds RUSD in: on the dev chain the XUDT instance the server names; on
 * testnet Fiber's whitelisted RUSD, pinned in the pocket package (never taken from the server alone).
 */
export function rusdAsset(settings: PocketSettings): PocketAsset | null {
  if (!settings.rusd) return null;
  if (settings.network === "dev") {
    try { return devTokenAsset(settings.rusd); } catch { return null; }
  }
  // A server naming any other token as RUSD is not trusted: RUSD is simply off on this page.
  return settings.network === "testnet" && sameScript(settings.rusd, TESTNET_RUSD.typeScript) ? TESTNET_RUSD : null;
}

/** The pocket channel a payment in this asset goes through. */
export function assetChoice(settings: PocketSettings, asset: AssetId): AssetChoice {
  if (asset === "ckb") return "ckb";
  const token = asset === "wbtc" ? wbtcAsset(settings) : rusdAsset(settings);
  if (!token) throw new PersonError(asset === "wbtc" ? "Lightning payments aren't available here." : "Payments in RUSD aren't available here.");
  return token;
}

export type PocketRole = "main" | "helper";

async function call(path: string, body: unknown, token: string | undefined, role: PocketRole, extraHeaders: Record<string, string> = {}): Promise<unknown> {
  const r = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-pocket-role": role, ...(token ? { authorization: `Bearer ${token}` } : {}), ...extraHeaders },
    body: JSON.stringify(body),
  });
  const j = (await r.json().catch(() => ({}))) as { result?: unknown; error?: string; code?: string };
  // The hub refused this pocket's tenant token: the pocket renews it and asks again (P1-6).
  if (r.status === 401 && j.code === "token_expired") throw new TenantTokenExpired(j.error);
  if (!r.ok) throw r.status === 502 || r.status === 403 || !j.error ? new Error(j.error ?? `Request failed (${r.status})`) : new PersonError(j.error);
  return "result" in j ? j.result : j;
}

/** A public CKB node on this network that neither Tsunagu nor the hub's operator runs (none on the dev chain). */
let independentRpc: string | null = null;

/** The pocket's server calls, tagged with which of the user's pockets is making them. */
function makeApi(role: PocketRole): PocketApi {
  const headers = { "content-type": "application/json", "x-pocket-role": role };
  return {
    tenant: (method, params, token) => call("/api/hub/tenant", { method, params }, token, role),
    // Chain reads the signer's checks rely on are cross-checked against a public CKB node Tsunagu
    // doesn't run (network.ts); everything else goes through Tsunagu's read-only proxy.
    ckb: crossCheckedCkb((method, params) => call("/api/hub/ckb", { method, params }, undefined, role), independentRpc),
    // Attaching a pocket and saving its backup carry this page's passkey check (audit 06, M1 and M2).
    register: (request) => call("/api/pocket/register", { request }, undefined, role, stepUpHeader()),
    renewToken: (request) => call("/api/pocket/token", { request }, undefined, role),
    async saveKit(sealed) {
      const r = await fetch("/api/pocket/kit", { method: "PUT", headers: { ...headers, ...stepUpHeader() }, body: JSON.stringify(sealed) });
      if (r.status === 403) throw new PersonError("Confirm with your passkey again to keep your backup up to date. Nothing was signed.");
      if (r.status === 409) {
        const j = (await r.json().catch(() => null)) as { storedVersion?: unknown } | null;
        if (typeof j?.storedVersion === "number") throw new KitVersionAhead(j.storedVersion);
      }
      if (!r.ok) throw new PersonError("Your backup could not be saved, so nothing was signed. Please try again.");
    },
    async uploadHashes(hashes, algorithm) {
      await call("/api/pocket/hash-pool", { hashes, ...(algorithm ? { algorithm } : {}) }, undefined, role);
    },
    async unusedHashes(algorithm) {
      const r = await fetch(`/api/pocket/hash-pool${algorithm ? `?algorithm=${algorithm}` : ""}`, { headers });
      if (!r.ok) throw new Error("Could not read the payment pool");
      return ((await r.json()) as { unused: number }).unused;
    },
    async requestTerms(paymentHash) {
      const r = await fetch(`/api/pocket/requests/${paymentHash}`, { headers });
      return r.ok ? ((await r.json()) as RequestTerms) : null;
    },
    async contracts() {
      const get = async (n: string) => new Uint8Array(await (await fetch(`/api/pocket/contracts/${n}`)).arrayBuffer());
      return { fundingLock: await get("funding-lock"), commitmentLock: await get("commitment-lock"), auth: await get("auth") };
    },
    sendTransaction: async (tx) => (await call("/api/hub/send-transaction", { tx }, undefined, role)) as string,
    async hubChannelState(channelId) {
      const r = await fetch(`/api/pocket/channel/${channelId}`, { headers });
      return r.ok ? ((await r.json()) as { state: string | null }).state : null;
    },
  };
}

/**
 * Unlock the backup key with the passkey's PRF extension. This ceremony is local only: its
 * output never leaves the browser, unlike a sign-in response, which goes to the server.
 */
/** How long the passkey prompt may stay unanswered before the page says so. */
const PASSKEY_WAIT_MS = 90_000;
const PASSKEY_NO_ANSWER = "The passkey prompt didn't answer, so nothing changed. If Tsunagu is open in another tab or window, finish or close it there, then try again here.";

export async function unlockKitKey(rpId: string): Promise<CryptoKey> {
  // The same passkey prompt is also the server's step-up check (audit 06, M1 and M2): its challenge
  // comes from the server, and the signed answer (never the PRF output) goes back for a grant that
  // lets this page attach a pocket and save its backup. If the server can't be asked, the backup key
  // is still unlocked locally, and those two actions are refused until the next unlock.
  const server = await stepUpOptions();
  // Name the person's own passkeys: browsers that can't pick one on their own still find it.
  const allowCredentials = server?.allowCredentials.length ? server.allowCredentials : await myPasskeys();
  // A prompt that never answers (another window holds the browser's passkey sheet, or none could
  // open) ends with a sentence and a way forward instead of "Unlocking your pocket…" for ever.
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), PASSKEY_WAIT_MS);
  const cred = (await navigator.credentials.get({
    signal: timeout.signal,
    publicKey: {
      challenge: server?.challenge ?? crypto.getRandomValues(new Uint8Array(32)),
      rpId,
      userVerification: "required",
      ...(allowCredentials.length ? { allowCredentials } : {}),
      extensions: { prf: { eval: { first: KIT_PRF_SALT } } } as AuthenticationExtensionsClientInputs,
    },
  }).catch((e: unknown) => {
    if (timeout.signal.aborted) throw new PersonError(PASSKEY_NO_ANSWER);
    throw e;
  }).finally(() => clearTimeout(timer))) as PublicKeyCredential | null;
  const prf = (cred?.getClientExtensionResults() as { prf?: { results?: { first?: ArrayBuffer } } } | undefined)?.prf?.results?.first;
  if (!prf) {
    // A passkey without PRF whose owner chose, at sign-up, to keep the backup key in this browser (ADR-230).
    const kept = cred ? await deviceKitKey(cred.id) : null;
    if (!kept) throw new PersonError("This passkey can't lock a pocket's backup, so it can't open a pocket here. Sign up again on your phone, or with a passkey saved to Google Password Manager or iCloud Keychain.");
    if (server && cred) await finishStepUp(cred);
    return kept;
  }
  if (server && cred) await finishStepUp(cred);
  return kitKeyFromPrf(new Uint8Array(prf));
}

/**
 * Moving between her own pocket screens (the pocket, Take money out) shouldn't ask for the passkey
 * every time (creator audit P2-13). The backup key she unlocked is kept in this tab's memory for a
 * few minutes and only those read-only screens reuse it; anything that spends or closes still asks
 * the passkey itself. The key is non-extractable (kitKeyFromPrf), never stored, and dropped when the
 * tab is hidden or left, or once the window passes. The window counts from the passkey check itself
 * (reuse never extends it) and matches STEP_UP_FRESH_MS, so a screen that reuses the key always holds
 * a step-up grant from the same check (ADR-159): nothing that needs a fresh check is let through.
 */
const RECENT_KIT_MS = 10 * 60_000;
let recentKit: { key: CryptoKey; at: number } | null = null;
let forgetOnHide = false;

export function rememberKitKey(key: CryptoKey): void {
  recentKit = { key, at: Date.now() };
  if (!forgetOnHide && typeof window !== "undefined") {
    forgetOnHide = true;
    window.addEventListener("pagehide", () => { recentKit = null; });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") recentKit = null; });
  }
}

/** The key unlocked in this tab a moment ago, for a read-only pocket screen; null when there is none. */
export function recentKitKey(): CryptoKey | null {
  if (!recentKit || Date.now() - recentKit.at > RECENT_KIT_MS) { recentKit = null; return null; }
  return recentKit.key;
}

/** This page's step-up grant, from its last passkey unlock: kept in memory only, never stored. */
let stepUpGrant: string | null = null;

/** The header that carries this page's step-up grant, when it has one (also used by lib/recovery-client.ts). */
export function stepUpHeader(): Record<string, string> {
  return stepUpGrant ? { "x-step-up": stepUpGrant } : {};
}

const fromB64url = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const toB64url = (b: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The server's challenge for a passkey check of the signed-in person, or null when it can't be asked. */
async function stepUpOptions(): Promise<{ challenge: Uint8Array<ArrayBuffer>; allowCredentials: PublicKeyCredentialDescriptor[] } | null> {
  const r = await fetch("/api/me/step-up/options", { method: "POST" }).catch(() => null);
  if (!r?.ok) return null;
  const j = (await r.json().catch(() => null)) as { challenge?: string; allowCredentials?: Array<{ id: string; transports?: string[] }> } | null;
  if (!j?.challenge) return null;
  return {
    challenge: fromB64url(j.challenge),
    allowCredentials: (j.allowCredentials ?? []).map((c) => ({ type: "public-key" as const, id: fromB64url(c.id), ...(c.transports?.length ? { transports: c.transports as AuthenticatorTransport[] } : {}) })),
  };
}

/** Send the signed answer (and nothing of the PRF output) for this page's step-up grant. */
async function finishStepUp(cred: PublicKeyCredential): Promise<void> {
  const a = cred.response as AuthenticatorAssertionResponse;
  const response = {
    id: cred.id, rawId: toB64url(cred.rawId), type: "public-key", clientExtensionResults: {},
    response: {
      clientDataJSON: toB64url(a.clientDataJSON), authenticatorData: toB64url(a.authenticatorData), signature: toB64url(a.signature),
      ...(a.userHandle ? { userHandle: toB64url(a.userHandle) } : {}),
    },
  };
  const r = await fetch("/api/me/step-up/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ response }) }).catch(() => null);
  const j = r?.ok ? ((await r.json().catch(() => null)) as { grant?: string } | null) : null;
  stepUpGrant = j?.grant ?? stepUpGrant;
}

/** The signed-in person's passkeys, as WebAuthn wants them named; none if they can't be read. */
async function myPasskeys(): Promise<PublicKeyCredentialDescriptor[]> {
  const r = await fetch("/api/me/passkeys").catch(() => null);
  if (!r?.ok) return [];
  const j = (await r.json().catch(() => null)) as { passkeys?: Array<{ id: string; transports: string[] }> } | null;
  return (j?.passkeys ?? []).map((p) => ({
    type: "public-key" as const,
    id: Uint8Array.from(atob(p.id.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
    ...(p.transports.length ? { transports: p.transports as AuthenticatorTransport[] } : {}),
  }));
}

/** Fetch a file and check it against its pinned SHA-256; refuse anything else. */
async function verifiedBytes(url: string, expected: string): Promise<ArrayBuffer> {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new PersonError("Your pocket couldn't be loaded. Check your connection and try again.");
  const bytes = await res.arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (digest !== expected) throw new PersonError("Your pocket's code didn't match what this app expects, so it wasn't run. Reload the page; if it persists, don't use Tsunagu on this network.");
  return bytes;
}

let wasmModule: Promise<WasmModule> | null = null;
/**
 * Load the pocket: its JavaScript glue and WASM are checked against hashes pinned in the app bundle
 * (lib/pocket-integrity.ts), and only the verified bytes run: the glue is imported from a blob of
 * exactly those bytes, and the WASM is instantiated from its checked bytes.
 */
export async function loadWasm(): Promise<WasmModule> {
  wasmModule ??= (async () => {
    const [glue, wasm] = await Promise.all([
      verifiedBytes(`/${POCKET_INTEGRITY.glueFile}`, POCKET_INTEGRITY.glue),
      verifiedBytes(`/${POCKET_INTEGRITY.wasmFile}`, POCKET_INTEGRITY.wasm),
    ]);
    const url = URL.createObjectURL(new Blob([glue], { type: "text/javascript" }));
    try {
      const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as WasmModule & { default: (init: { module_or_path: ArrayBuffer }) => Promise<unknown> };
      await mod.default({ module_or_path: wasm });
      return mod;
    } finally {
      URL.revokeObjectURL(url);
    }
  })().catch((e: unknown) => { wasmModule = null; throw e; });
  return wasmModule;
}

/** Open this device's pocket (or create one), with its durable store and host bridge installed. */
/**
 * Open this device's pocket. The helper (an always-on computer) keeps its own keys and state apart
 * from the main pocket, so one device could even hold both without them touching.
 */
/** Said when another tab or window of this browser has the pocket open (QA area C, finding 9). */
export const POCKET_IN_OTHER_TAB = "Your pocket screen is open in another Tsunagu tab or window, and only one can use your pocket at a time. Pay from that tab, or leave its pocket screen, then try again here.";

/** The pocket roles this page is serving now (its pocket screen keeps signing): see serveLock. */
const servingHere = new Set<PocketRole>();

/**
 * While a page serves its pocket (the pocket screen or the helper keep signing for incoming
 * payments), it holds the browser's lock for that pocket (Web Locks, shared by every tab of this
 * site). The signer keeps its live state in the serving page, so a payment signed from another tab
 * at the same time would trip over it. Returns the release.
 */
export function serveLock(role: PocketRole): () => void {
  if (typeof navigator === "undefined" || !navigator.locks) return () => undefined;
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  servingHere.add(role);
  void navigator.locks.request(`tsunagu-pocket:${role}`, () => held).catch(() => undefined);
  return () => { servingHere.delete(role); release(); };
}

/** Refuse, with a way forward, when another tab is serving this pocket (QA area C, finding 9). */
async function notServedElsewhere(role: PocketRole): Promise<void> {
  if (servingHere.has(role) || typeof navigator === "undefined" || !navigator.locks) return;
  const free = await navigator.locks.request(`tsunagu-pocket:${role}`, { ifAvailable: true }, (lock) => lock !== null);
  if (!free) throw new PersonError(POCKET_IN_OTHER_TAB);
}

export async function getPocket(settings: PocketSettings, kitKey: CryptoKey, create: boolean, role: PocketRole = "main"): Promise<Pocket | null> {
  await notServedElsewhere(role);
  const prefix = role === "helper" ? "tsunagu-helper" : "tsunagu-pocket";
  const [signer, meta] = await Promise.all([openSignerStore(prefix), openSignerStore(`${prefix}-meta`)]);
  // The pocket trusts the network the page names, with that network's own pinned scripts and
  // currency; a mainnet page never runs a pocket on testnet's (P2-4).
  const chain = settings.network;
  independentRpc = networkProfile(chain).deployment?.independentCkbRpc ?? null;
  const api = makeApi(role);
  installHost(api, signer);
  const wasm = await loadWasm();
  const config = { lspNodeId: settings.lspNodeId, platformFeeBasisPoints: settings.platformFeeBasisPoints, kitKey, chain,
    lightningAsset: wbtcAsset(settings)?.typeScript ?? null };
  const existing = await Pocket.open(wasm, api, meta, config);
  // A sign-in close to lapsing is renewed on every open, a week ahead (the hub issues 30-day tokens).
  if (existing) await existing.renewTokenIfDue().catch(() => undefined);
  if (existing || !create) return existing;
  return Pocket.create(wasm, api, meta, config);
}

export async function devFundingInfo(): Promise<{ fundingLockScript: unknown; walletLockScript: unknown }> {
  const r = await fetch("/api/dev/funding");
  if (!r.ok) throw new Error("Development funding is not available");
  return r.json() as Promise<{ fundingLockScript: unknown; walletLockScript: unknown }>;
}

export async function devSignFunding(unsignedFundingTx: unknown): Promise<unknown> {
  return call("/api/dev/funding", { unsigned_funding_tx: unsignedFundingTx }, undefined, "main");
}

/**
 * Fund and open the pocket's channel, then wait until it is ready to pay and receive. On the
 * development chain Fiber's fixture node funds it; on testnet the user's CKB wallet will (T-8).
 */
export async function openFunded(pocket: Pocket, settings: PocketSettings, amount: bigint, onStep: (step: string) => void, wallet?: FundingSource): Promise<void> {
  if (!wallet && !settings.devChain) throw new PersonError("Connect your CKB wallet first. It pays for your pocket.");
  const tooSmall = pocketFundingRefusal(amount);
  if (tooSmall) throw new PersonError(tooSmall);
  // The hub can refuse to sign its own side of a funding after the wallet signed (a race in Fiber's
  // hosted LSP, ADR-27: "peer-added input has the local funding source lock args"). Nothing is
  // spent then, so a fresh attempt is safe.
  for (let attempt = 1; attempt <= FUNDING_ATTEMPTS; attempt++) {
    // Said with how long it takes, once (fan audit F-22): a first pocket opens in about 15 seconds.
    onStep(attempt === 1 ? `Setting up your pocket on the network. This takes ${settings.devChain ? "about 15 seconds" : "about a minute"}, and only happens once…` : "The network didn't take that one. Trying again…");
    await withChainRetries(async () => {
      if (wallet) {
        await pocket.openChannel({ fundingShannons: amount, ...wallet, sign: signing(wallet.sign) });
      } else {
        const { fundingLockScript, walletLockScript } = await devFundingInfo();
        await pocket.openChannel({ fundingShannons: amount, shutdownScript: walletLockScript, fundingLockScript, sign: signing(devSignFunding) });
      }
    }, onStep);
    onStep("Waiting for the network to confirm. Usually a few seconds…");
    const outcome = await waitForChannel(pocket, "ckb");
    if (outcome === "ready") {
      await pocket.fillHashPool();
      return;
    }
    if (outcome === "slow") throw new PersonError("The network has not confirmed your pocket yet. Your money is safe; check again in a few minutes.");
  }
  throw new PersonError("The network didn't accept the setup. Nothing was taken; please try again.");
}

/**
 * Openings tried before the person is told. The hub drops about 3 in 100 openings to the race in
 * ADR-27 (45 of 1,577 on the dev hub). It is a timing race, so tries fail about independently and
 * three tries leave about 2 in 100,000.
 */
const FUNDING_ATTEMPTS = 3;
const CHAIN_RETRIES = 3;
const CHAIN_RETRY_MS = 5_000;
/**
 * A failed read of the chain is retried only within this window of the opening's start: a hub that
 * does not answer at all takes the gateway's two-minute limit per try, and three such tries would
 * leave the person waiting six minutes. Past it, they are told and can try again later.
 */
const CHAIN_RETRY_WINDOW_MS = 150_000;
/**
 * The hub failed to read the chain while building the funding transaction (seen on the public
 * testnet RPC: "error decoding response body"). Nothing has been signed yet, and repeating the
 * same opening intent reuses the same channel key (SDK), so trying again is safe.
 */
const CHAIN_HICCUP = /Failed to build unsigned funding tx|Failed to call CKB RPC|error decoding response body|timed out/i;

/**
 * After this long with no answer from the network while a pocket opens, the person is told it is
 * slow rather than left on a silent step. (On 7 Dec the public testnet RPC stopped answering while
 * a pocket opened; the page sat on "Setting up your pocket" for over ten minutes with no word.)
 */
const SLOW_NETWORK_MS = 45_000;

async function withChainRetries(open: () => Promise<void>, onStep: (step: string) => void): Promise<void> {
  // The notice covers waiting on the network only: once the wallet is asked to sign, the person is
  // the one being waited on, and the approval prompt says so.
  const slow = setTimeout(() => onStep("The CKB network is slow right now. Still working on it; nothing has been taken."), SLOW_NETWORK_MS);
  const stopSlowNotice = () => clearTimeout(slow);
  slowNoticeStops.add(stopSlowNotice);
  try {
    return await withChainRetriesInner(open, onStep);
  } finally {
    stopSlowNotice();
    slowNoticeStops.delete(stopSlowNotice);
  }
}

/** Pending slow-network notices, stopped as soon as a wallet is asked to sign (see signing()). */
const slowNoticeStops = new Set<() => void>();

/** A wallet's signer that first stops the slow-network notice: from here the person is being waited on. */
function signing<T extends unknown[], R>(sign: (...args: T) => Promise<R>): (...args: T) => Promise<R> {
  return (...args: T) => {
    for (const stop of slowNoticeStops) stop();
    return sign(...args);
  };
}

async function withChainRetriesInner(open: () => Promise<void>, onStep: (step: string) => void): Promise<void> {
  const start = Date.now();
  for (let attempt = 1; ; attempt++) {
    try {
      return await open();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (!CHAIN_HICCUP.test(message)) throw e;
      if (attempt >= CHAIN_RETRIES || Date.now() - start >= CHAIN_RETRY_WINDOW_MS) throw new PersonError("The CKB network didn't answer while setting up your pocket. Nothing was taken; please try again in a minute.", { cause: e });
      onStep("The CKB network was slow to answer. Trying again…");
      await new Promise((r) => setTimeout(r, CHAIN_RETRY_MS * attempt));
    }
  }
}
const READY_LIMIT_MS = 180_000;

async function openingFailed(channelId: string): Promise<boolean> {
  const r = await fetch(`/api/pocket/opening/${channelId}`).catch(() => null);
  return Boolean(((await r?.json().catch(() => null)) as { failed?: boolean } | null)?.failed);
}

/**
 * Wait for the channel of `asset` to be ready, or for the hub to record its opening as failed. The
 * hub's record is the signal: the pocket's own half of an aborted opening stays in its funding
 * state, because Fiber keeps a tenant channel whose signed funding was submitted (ADR-27).
 */
async function waitForChannel(pocket: Pocket, asset: AssetChoice): Promise<"ready" | "aborted" | "slow"> {
  const start = Date.now();
  let outcome: "ready" | "aborted" | "slow" = "slow";
  await pocket.settle(async () => {
    const ch = await pocket.channel(asset);
    if (ch?.state?.state_name === "ChannelReady") { outcome = "ready"; return true; }
    const id = asset === "ckb" ? pocket.channelId : pocket.tokenChannelIdOf(asset);
    if (ch?.state?.state_name === "Closed" || (id && (await openingFailed(id)))) { outcome = "aborted"; return true; }
    return Date.now() - start > READY_LIMIT_MS;
  }, READY_LIMIT_MS + 5_000);
  return outcome;
}

/** Start a tip and pay it from this device's pocket, in the jar's asset. Returns the request id. */
export async function tip(pocket: Pocket, handle: string, blockId: string, price: bigint, message: string, asset: AssetChoice = "ckb", privacy: { private?: boolean; anonymous?: boolean } = {}): Promise<{ id: string; paymentHash: string; status: PayOutcome }> {
  const r = await fetch("/api/payment-requests", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
    body: JSON.stringify({ handle, blockId, price: price.toString(), message, asset: asset === "ckb" ? "ckb" : "rusd", private: Boolean(privacy.private), anonymous: Boolean(privacy.anonymous) }),
  });
  const j = (await r.json().catch(() => ({}))) as { id?: string; invoice?: string; paymentHash?: string; price?: string; payAsset?: string; error?: string };
  if (!r.ok || !j.id || !j.invoice || !j.paymentHash || !j.price) throw new PersonError(j.error ?? "Could not start the payment");
  // Paid in what the server charged in, from that asset's channel, whatever this page assumed.
  const status = await payRequest(pocket, { invoice: j.invoice, paymentHash: j.paymentHash, price: j.price, payAsset: j.payAsset, id: j.id });
  return { id: j.id, paymentHash: j.paymentHash, status };
}

/**
 * The channel a payment in `asset` leaves this pocket from. RUSD goes from the pocket's RUSD channel;
 * a pocket without one is told to add RUSD first, before anything is asked of the hub.
 */
export function payingChannel(pocket: Pocket, asset: AssetId): AssetChoice {
  if (asset === "ckb") return "ckb";
  const held = heldToken(pocket, asset);
  if (!held) throw new PersonError(asset === "wbtc" ? "Your pocket holds no wBTC yet." : "This is paid in RUSD. Add RUSD to your pocket first, then come back.");
  return held;
}

/** The pocket's channel token for a token asset, by the name it was opened under; null when it holds none. */
export function heldToken(pocket: Pocket, asset: "rusd" | "wbtc"): PocketAsset | null {
  return pocket.tokenAssets.find((a) => a.name === TOKEN_NAMES[asset]) ?? null;
}

/** What this pocket can spend now in `asset` (0 when it has no ready channel in it). */
export async function spendable(pocket: Pocket, asset: AssetId): Promise<bigint> {
  if (asset !== "ckb" && !heldToken(pocket, asset)) return 0n;
  const channel = payingChannel(pocket, asset);
  const ch = await pocket.channel(channel);
  return ch?.state?.state_name === "ChannelReady" ? ((await pocket.balance(channel))?.spendable ?? 0n) : 0n;
}

/**
 * What the pocket can spend now in one channel, read from the hub, for the payment-failed screen.
 * Null when the read fails: the screen then leaves the figure out rather than guess it.
 */
export async function pocketNow(pocket: Pocket, asset: AssetChoice | AssetId): Promise<bigint | null> {
  try {
    const channel = asset === "ckb" || asset === "rusd" || asset === "wbtc" ? payingChannel(pocket, asset) : asset;
    return (await pocket.balance(channel))?.spendable ?? null;
  } catch {
    return null;
  }
}

/**
 * Pay a payment request the server just made (an instant sale), from the channel in its asset. A
 * RUSD price is checked against the pocket's RUSD first, so "not enough" never reaches the hub.
 */
/**
 * Pay a request from this pocket in its asset. With the request `id`, the payment reads as on its way
 * (Pending) as soon as the server sees it held for a payee who is away, instead of after the whole wait.
 */
export async function payRequest(pocket: Pocket, j: { invoice: string; paymentHash: string; price: string; payAsset?: string | null; id?: string }): Promise<PayOutcome> {
  const asset: AssetId = j.payAsset === "rusd" ? "rusd" : j.payAsset === "wbtc" ? "wbtc" : "ckb";
  if (asset !== "ckb") {
    const have = await spendable(pocket, asset);
    if (have < BigInt(j.price)) throw new PersonError(`Your pocket has ${formatAmount(have, asset)} ready; this needs ${formatAmount(BigInt(j.price), asset)}. Add RUSD to your pocket first.`);
  }
  const channel = payingChannel(pocket, asset);
  try {
    const id = j.id;
    const waiting = id ? async () => (await requestStatus(id)).status === "waiting" : undefined;
    return await pocket.pay(j.invoice, j.paymentHash, BigInt(j.price), undefined, undefined, channel, waiting);
  } catch (e) {
    // The hub refused to start it (no way through to the payee, for example her pocket is closed),
    // or this pocket stopped it before it left. Read the hub's own record: none, or Failed, is a
    // payment that took nothing, and gets the same failed screen as one that failed on its way
    // (QA area C, finding 4: a second try said only "That didn't work"). Anything else is passed on.
    const record = await pocket.paymentRecord(j.paymentHash);
    if (record === "none" || record === "Failed") return "Failed";
    throw e;
  }
}

/** Dev chain only: Fiber's fixture wallet sends plain CKB to `lock` (the pocket's fee reserve). */
export async function devFundReserve(lock: Script, shannons: bigint): Promise<string> {
  return (await call("/api/dev/reserve", { lock, shannons: shannons.toString() }, undefined, "main")) as string;
}

/**
 * Open the pocket's RUSD channel with `tokenAmount` (base units), then wait until it is ready. The
 * wallet pays the tokens, the channel's CKB reserve and, first, the pocket's CKB fee reserve. On the
 * dev chain Fiber's fixture node is the wallet; elsewhere the person's own wallet.
 */
export async function openTokenFunded(pocket: Pocket, settings: PocketSettings, tokenAmount: bigint, onStep: (step: string) => void, wallet?: FundingSource, token: "rusd" | "wbtc" = "rusd"): Promise<void> {
  const asset = token === "wbtc" ? wbtcAsset(settings) : rusdAsset(settings);
  const name = TOKEN_NAMES[token];
  if (!asset) throw new PersonError(`${name} isn't available on this network.`);
  if (!wallet && !settings.devChain) throw new PersonError(`Connect your CKB wallet first. Your ${name} comes from it.`);
  // The hub can refuse to sign its side after the wallet signed (ADR-27). Nothing of the person's
  // moves then, and the pocket's own half of that opening never reads Closed, so the hub's record
  // of the failure is what says to try again, replacing the failed opening.
  let failedOpening: string | undefined;
  for (let attempt = 1; attempt <= FUNDING_ATTEMPTS; attempt++) {
    if (attempt > 1) onStep("The network didn't take that one. Trying again…");
    await openTokenOnce(pocket, asset, tokenAmount, onStep, wallet, failedOpening);
    onStep("Waiting for the network to confirm…");
    const outcome = await waitForChannel(pocket, asset);
    if (outcome === "ready") {
      // A wBTC channel is what Lightning payments arrive in: publish its sha256 hashes at once, so
      // fans can pay with Lightning while the creator is away.
      if (token === "wbtc") await pocket.fillLightningPool().catch(() => undefined);
      return;
    }
    if (outcome === "slow") throw new PersonError(`The network has not confirmed your ${name} pocket yet. Your money is safe; check again in a few minutes.`);
    failedOpening = pocket.tokenChannelIdOf(asset) ?? undefined;
  }
  throw new PersonError(`The network didn't accept your ${name} pocket. Nothing was taken; try again in a few minutes.`);
}

async function openTokenOnce(pocket: Pocket, asset: PocketAsset, tokenAmount: bigint, onStep: (step: string) => void, wallet: FundingSource | undefined, replacingFailedOpening: string | undefined): Promise<void> {
  onStep("Setting aside your pocket's network-fee reserve…");
  const replacing = replacingFailedOpening ? { replacingFailedOpening } : {};
  await withChainRetries(async () => {
    if (wallet) {
      if (!wallet.payTo) throw new PersonError("This wallet can't set aside the fee reserve.");
      await pocket.openTokenChannel({ asset, tokenAmount, shutdownScript: wallet.shutdownScript as Script, fundingLockScript: wallet.fundingLockScript,
        ...(wallet.fundingLockScriptCellDeps ? { fundingLockScriptCellDeps: wallet.fundingLockScriptCellDeps } : {}),
        ...(wallet.fundingFeeRate ? { fundingFeeRate: wallet.fundingFeeRate } : {}),
        ...replacing,
        sign: signing(wallet.sign), fundReserve: (lock, shannons) => (wallet.payTo as NonNullable<FundingSource["payTo"]>)(lock, shannons) });
    } else {
      const { fundingLockScript, walletLockScript } = await devFundingInfo();
      await pocket.openTokenChannel({ asset, tokenAmount, shutdownScript: walletLockScript as Script, fundingLockScript, sign: signing(devSignFunding), fundReserve: devFundReserve, ...replacing });
    }
  }, onStep);
}

export interface RequestStatus { status: string; receipt: string | null; returnsAt: string | null }

/**
 * Give up a request this pocket could not pay, so what it holds (a shop unit) is free at once. The
 * server refuses anything on its way; if this call is lost, the server's own sweep frees it later.
 */
export function abandonRequest(id: string): void {
  void fetch(`/api/payment-requests/${id}/abandon`, { method: "POST" }).catch(() => undefined);
}

export async function requestStatus(id: string): Promise<RequestStatus> {
  const r = await fetch(`/api/payment-requests/${id}`);
  if (!r.ok) throw new PersonError("Could not check the payment");
  return r.json() as Promise<RequestStatus>;
}

/** A message fit to show a person: only our own sentences pass (lib/person-error.ts). */
export { friendlyError } from "./person-error";

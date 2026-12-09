"use client";

import { ccc } from "@ckb-ccc/core";
import { JoyId } from "@ckb-ccc/joy-id";
import { spore } from "@ckb-ccc/spore";
import { decryptFile, unlockKeyFromSecret, unwrapKey } from "@tsunagu/core";
import { chainClient, KEEPSAKE_MARGIN_FEE, outPointFrom, scriptJson, sporeInfo, type KeepsakeChainConfig } from "./keepsake-chain";
import { PersonError } from "./person-error";

/**
 * Keepsakes in the browser (PLAN 10.4): the person's own CKB wallet builds, signs and pays for every
 * keepsake transaction. Tsunagu's server only checks them, co-signs a paid mint for the creator's
 * cluster, and relays them to the chain; it never holds the wallet's key.
 */

export type KeepsakeWalletKind = "joyid" | "test-key" | "dev";

export interface KeepsakeWallet {
  kind: KeepsakeWalletKind;
  signer: ccc.Signer;
  address: string;
  lock: ccc.Script;
  /** Spendable CKB in shannons, as the chain reports it. */
  balance: bigint;
}

async function json<T>(r: Response): Promise<T> {
  const j = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new PersonError(j.error ?? "That didn't work, and nothing was taken. Try again.");
  return j;
}
const post = (url: string, body: unknown): Promise<Response> =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: ccc.stringify(body) });

export function keepsakeClient(chain: KeepsakeChainConfig): ccc.Client {
  return chainClient(chain, `${window.location.origin}/api/ckb-rpc`);
}

/**
 * Connect the wallet that will hold the keepsake. JoyID opens its own window, so call this from a
 * tap. On the dev chain each account gets its own funded test wallet; a QA test key on testnet.
 */
export async function connectKeepsakeWallet(chain: KeepsakeChainConfig, kind: KeepsakeWalletKind): Promise<KeepsakeWallet> {
  const client = keepsakeClient(chain);
  let signer: ccc.Signer;
  if (kind === "joyid") {
    if (chain.network === "dev") throw new PersonError("JoyID works on the CKB testnet and mainnet, not on the development chain.");
    signer = new JoyId.CkbSigner(client, "Tsunagu", `${window.location.origin}/icon.svg`);
  } else {
    const r = await fetch(kind === "dev" ? "/api/dev/keepsake-wallet" : "/api/dev/wallet-key");
    if (!r.ok) throw new PersonError("No test wallet is set up here.");
    signer = new ccc.SignerCkbPrivateKey(client, ((await r.json()) as { key: string }).key);
  }
  if (!(await signer.isConnected())) await signer.connect();
  const [addressObj, balance] = await Promise.all([signer.getRecommendedAddressObj(), signer.getBalance()]);
  return { kind, signer, address: addressObj.toString(), lock: addressObj.script, balance };
}

export interface MintPlan {
  keepsakeId: string; contentType: string; content: string; clusterId: string; proxyOutPoint: string;
  issuerLock: { codeHash: string; hashType: string; args: string }; capacity: string; reservedUntil: string; chain: KeepsakeChainConfig;
}

/** Ask the server to set the mint up; it answers 202 while the creator's cluster is on its way. */
export async function prepareKeepsake(slug: string, wallet: KeepsakeWallet, onWait: () => void): Promise<MintPlan> {
  const until = Date.now() + 4 * 60_000;
  while (Date.now() < until) {
    const r = await post(`/api/keepsakes/r/${slug}/prepare`, { lock: scriptJson(wallet.lock) });
    if (r.status !== 202) return json<MintPlan>(r);
    onWait();
    await new Promise((res) => setTimeout(res, 3000));
  }
  throw new PersonError("The chain is slow right now, so nothing was taken. Try again in a few minutes.");
}

/**
 * Build the mint in the buyer's wallet: their CKB pays for the keepsake's cell and the fee; the
 * issuer's set-aside cell joins (and comes straight back) to vouch for the creator's cluster. The
 * wallet signs its own part only; Tsunagu adds the issuer's signature after checking.
 */
export async function mintKeepsake(slug: string, wallet: KeepsakeWallet, plan: MintPlan): Promise<{ sporeId: string; txHash: string }> {
  const signer = wallet.signer;
  const client = signer.client;
  const tx = ccc.Transaction.from({});
  await tx.completeInputsAtLeastOne(signer);
  tx.addInput({ previousOutput: outPointFrom(plan.proxyOutPoint) });
  const { tx: built } = await spore.createSpore({
    signer, to: wallet.lock, tx, clusterMode: "lockProxy", scriptInfo: sporeInfo(plan.chain),
    data: { contentType: plan.contentType, content: plan.content, clusterId: plan.clusterId },
  });
  const at = built.outputs.findIndex((o) => o.type?.codeHash === plan.chain.spore.codeHash);
  const out = built.outputs[at];
  if (!out) throw new PersonError("The keepsake couldn't be built. Try again.");
  // Exactly the CKB the buyer was shown: its bytes plus one CKB of margin.
  out.capacity = BigInt(plan.capacity);
  const issuer = ccc.Script.from(plan.issuerLock as ccc.ScriptLike);
  await built.addCellDepsOfKnownScripts(client, ccc.KnownScript.Secp256k1Blake160);
  // The issuer's signature slot exists before the fee is worked out, or the fee comes up short.
  await built.prepareSighashAllWitness(issuer, 65, client);
  await built.completeFeeBy(signer);
  const signed = await signer.signOnlyTransaction(built);
  return json(await post(`/api/keepsakes/r/${slug}/mint`, { tx: JSON.parse(ccc.stringify(signed)) as unknown }));
}

export type HolderAccess =
  | { kind: "unlock"; holder: string; assetId: string; paymentHash: string; secret: string; wrap: string; mime: string; fileName: string; grant: string }
  | { kind: "membership"; holder: string; club: string; creator: string; perks: string[]; validUntil: string }
  | { kind: "edition"; holder: string; item: string; edition: { first: number; of: number; quantity: number } | null };

/** Prove this wallet holds the keepsake by signing a one-time challenge; the server reads the chain. */
export async function proveHolder(keepsakeId: string, wallet: KeepsakeWallet): Promise<HolderAccess> {
  const { message } = await json<{ message: string }>(await post(`/api/keepsakes/${keepsakeId}/challenge`, {}));
  const s = await wallet.signer.signMessage(message);
  const a = await json<HolderAccess | { kind: "not-held"; reason: string }>(await post(`/api/keepsakes/${keepsakeId}/open`, { message, address: wallet.address, signature: { signature: s.signature, identity: s.identity, signType: s.signType } }));
  if (a.kind === "not-held") throw new PersonError(a.reason);
  return a;
}

/** Open a held unlock here: the key comes from the payment's secret, the file under a short grant. */
export async function openHeldUnlock(a: Extract<HolderAccess, { kind: "unlock" }>): Promise<{ url: string; mime: string; fileName: string }> {
  const contentKey = await unwrapKey(await unlockKeyFromSecret(a.secret, a.paymentHash, a.assetId), a.wrap);
  const file = await fetch(`/api/unlocks/asset/${a.assetId}`, { headers: { "x-keepsake-grant": a.grant } });
  if (!file.ok) throw new PersonError("The file couldn't be fetched. Try again.");
  const plain = await decryptFile(new Uint8Array(await file.arrayBuffer()), contentKey);
  return { url: URL.createObjectURL(new Blob([new Uint8Array(plain)], { type: a.mime })), mime: a.mime, fileName: a.fileName };
}

/** A fee taken from the keepsake's own margin when the giver's wallet has no other CKB. */
const MARGIN_FEE = KEEPSAKE_MARGIN_FEE;

/** Give the keepsake to another CKB address, from the holder's wallet. Access goes with it. */
export async function giveKeepsake(keepsakeId: string, sporeId: string, chain: KeepsakeChainConfig, wallet: KeepsakeWallet, toAddress: string): Promise<string> {
  let to: ccc.Script;
  try { to = (await ccc.Address.fromString(toAddress.trim(), wallet.signer.client)).script; } catch { throw new PersonError("That isn't a CKB address on this network."); }
  if (to.eq(wallet.lock)) throw new PersonError("That's your own wallet. Give it to someone else's address.");
  const held = await spore.findSpore(wallet.signer.client, sporeId, [sporeInfo(chain)]);
  if (!held) throw new PersonError("The chain doesn't show this keepsake right now. Try again in a moment.");
  const { tx } = await spore.transferSpore({ signer: wallet.signer, id: sporeId, to, scripts: [sporeInfo(chain)] });
  const out = tx.outputs.find((o) => o.type?.codeHash === chain.spore.codeHash);
  if (!out) throw new PersonError("The gift couldn't be built. Try again.");
  // It keeps every CKB it holds, margin included (CCC would size it down to its bytes).
  out.capacity = held.cell.cellOutput.capacity;
  try {
    await tx.completeFeeBy(wallet.signer);
  } catch {
    // No other CKB in this wallet: the fee comes out of the keepsake's own margin.
    out.capacity -= MARGIN_FEE;
  }
  const signed = await wallet.signer.signOnlyTransaction(tx);
  return (await json<{ txHash: string }>(await post(`/api/keepsakes/${keepsakeId}/send`, { action: "gift", tx: JSON.parse(ccc.stringify(signed)) as unknown }))).txHash;
}

/** Melt the keepsake: its cell is destroyed and all its CKB returns to the holder's wallet. */
export async function meltKeepsake(keepsakeId: string, sporeId: string, chain: KeepsakeChainConfig, wallet: KeepsakeWallet): Promise<string> {
  const { tx } = await spore.meltSpore({ signer: wallet.signer, id: sporeId, scripts: [sporeInfo(chain)] });
  await tx.completeFeeBy(wallet.signer);
  const signed = await wallet.signer.signOnlyTransaction(tx);
  return (await json<{ txHash: string }>(await post(`/api/keepsakes/${keepsakeId}/send`, { action: "melt", tx: JSON.parse(ccc.stringify(signed)) as unknown }))).txHash;
}

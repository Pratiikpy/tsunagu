import { ccc } from "@ckb-ccc/core";
import { JsonRpcTransformers, type JsonRpcTransaction } from "@ckb-ccc/core/advanced";
import { JoyId } from "@ckb-ccc/joy-id";
import { PersonError } from "./person-error";

/**
 * The person's own CKB wallet, which funds their pocket (T-8).
 *
 * Fiber's external funding: the hub builds the funding transaction from the wallet's cells and the
 * wallet signs only the witnesses of its own inputs. Nothing else in the transaction may change
 * (fiber-docs, concept/channels/external-funding). Approach studied from the funding example the
 * Fiber docs link (joii2020/fiber-wallet, no licence, so no code taken).
 *
 * The wallet reads the chain through Tsunagu's read-only JSON-RPC endpoint (/api/ckb-rpc): the
 * page's Content Security Policy lets it talk to nobody else.
 */

export type WalletNetwork = "dev" | "testnet" | "mainnet";
export type WalletKind = "joyid" | "test-key";

/**
 * Funding fee rate for wallets whose signature is larger than the standard one. Fiber balances the
 * funding fee assuming a secp256k1 witness (~85 bytes) and defaults to 1,000 shannons/KB, which is
 * CKB's minimum relay rate; a JoyID witness (CCC reserves 1,000 bytes for it) makes the transaction
 * about 2.5 times larger, so the paid rate would fall below the minimum and the node would reject
 * it. 4,000 shannons/KB covers witnesses up to four times the estimate (well under 0.0001 CKB).
 */
export const LARGE_WITNESS_FUNDING_FEE_RATE = 4000n;

export interface FundingSource {
  readonly fundingLockScript: unknown;
  /** shannons/KB for the funding transaction; omitted means Fiber's default. */
  readonly fundingFeeRate?: bigint;
  readonly fundingLockScriptCellDeps?: unknown[];
  /** Where the pocket's money goes when it closes: back to the same wallet. */
  readonly shutdownScript: unknown;
  readonly sign: (unsignedFundingTx: unknown) => Promise<{ signed_funding_tx: unknown }>;
  /** Send plain CKB from the wallet to `lock` (a pocket's fee reserve); resolves to the tx hash. */
  readonly payTo?: (lock: { code_hash: string; hash_type: string; args: string }, shannons: bigint) => Promise<string>;
}

export interface ConnectedWallet {
  readonly kind: WalletKind;
  readonly signer: ccc.Signer;
  readonly address: string;
  /** Spendable CKB in shannons, as the chain reports it. */
  readonly balance: bigint;
}

function clientFor(network: WalletNetwork): ccc.Client {
  const urls: [string] = [`${window.location.origin}/api/ckb-rpc`];
  return network === "mainnet" ? ccc.ClientPublicMainnet.open({ urls }).value : ccc.ClientPublicTestnet.open({ urls }).value;
}

/** Connect the person's wallet. JoyID opens its own window, so call this from a tap. */
export async function connectWallet(kind: WalletKind, network: WalletNetwork): Promise<ConnectedWallet> {
  const client = clientFor(network);
  let signer: ccc.Signer;
  if (kind === "joyid") {
    if (network === "dev") throw new PersonError("JoyID works on the CKB testnet and mainnet, not on the development chain.");
    signer = new JoyId.CkbSigner(client, "Tsunagu", `${window.location.origin}/icon.svg`);
  } else {
    if (network === "mainnet") throw new PersonError("Test wallets don't exist on mainnet.");
    const r = await fetch("/api/dev/wallet-key");
    if (!r.ok) throw new PersonError("No test wallet is set up here");
    signer = new ccc.SignerCkbPrivateKey(client, ((await r.json()) as { key: string }).key);
  }
  if (!(await signer.isConnected())) await signer.connect();
  if (kind === "joyid") {
    // Sub-key JoyID accounts unlock through COTA data the frozen funding transaction cannot carry.
    const identity = JSON.parse(await signer.getIdentity()) as { keyType?: string };
    if (identity.keyType === "sub_key") {
      await signer.disconnect().catch(() => undefined);
      throw new PersonError("This JoyID account signs with a sub key, which can't fill a pocket yet. Sign in to JoyID with its main passkey.");
    }
  }
  const [address, balance] = await Promise.all([signer.getRecommendedAddress(), signer.getBalance()]);
  return { kind, signer, address, balance };
}

/** The wallet lock's cell deps when it isn't the chain's default lock (which the hub already knows). */
async function lockCellDeps(client: ccc.Client, lock: ccc.Script): Promise<unknown[] | undefined> {
  const secp = await client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);
  if (secp.codeHash === lock.codeHash && secp.hashType === lock.hashType) return undefined;
  for (const known of [ccc.KnownScript.JoyId, ccc.KnownScript.OmniLock]) {
    const info = await client.getKnownScript(known).catch(() => null);
    if (info && info.codeHash === lock.codeHash && info.hashType === lock.hashType) {
      const deps = await client.getCellDeps(info.cellDeps);
      return deps.map((d) => JsonRpcTransformers.cellDepFrom(d));
    }
  }
  throw new PersonError("This wallet's address type can't fund a pocket yet. Use a JoyID wallet.");
}

/**
 * Sign the hub's funding transaction with the wallet. The transaction is frozen: only the witnesses
 * of the wallet's inputs are filled, then copied back onto the exact transaction the hub built.
 */
async function signFunding(wallet: ConnectedWallet, unsigned: unknown): Promise<{ signed_funding_tx: unknown }> {
  const original = unsigned as JsonRpcTransaction;
  const tx = JsonRpcTransformers.transactionTo(original);
  const lock = (await wallet.signer.getRecommendedAddressObj()).script;
  let ours = 0;
  for (const input of tx.inputs) {
    const cell = await input.getCell(wallet.signer.client);
    if (cell?.cellOutput.lock.eq(lock)) ours++;
  }
  if (ours === 0) throw new PersonError("The funding transaction spends nothing from your wallet, so it was not signed.");
  const signed = await wallet.signer.signOnlyTransaction(tx);
  const before = JSON.stringify({ ...JsonRpcTransformers.transactionFrom(tx), witnesses: [] });
  const after = JSON.stringify({ ...JsonRpcTransformers.transactionFrom(signed), witnesses: [] });
  if (before !== after) throw new PersonError("Your wallet changed the funding transaction instead of only signing it, so it was not sent.");
  return { signed_funding_tx: { ...original, witnesses: signed.witnesses.map((w) => ccc.hexFrom(w)) } };
}

/**
 * Funding from the connected wallet. `approve` waits for the person to tap "Approve in your wallet"
 * once the hub has built the transaction, so the wallet's window opens from a tap (not blocked).
 */
export async function walletFunding(wallet: ConnectedWallet, approve: () => Promise<void>): Promise<FundingSource> {
  const lock = ccc.Script.from((await wallet.signer.getRecommendedAddressObj()).script);
  const script = JsonRpcTransformers.scriptFrom(lock);
  const cellDeps = await lockCellDeps(wallet.signer.client, lock);
  return {
    fundingLockScript: script,
    ...(cellDeps ? { fundingLockScriptCellDeps: cellDeps } : {}),
    // Every wallet pays this rate, so a JoyID signature (larger than Fiber's estimate) still clears
    // the minimum; for a standard key it costs a few thousand shannons more.
    fundingFeeRate: LARGE_WITNESS_FUNDING_FEE_RATE,
    shutdownScript: script,
    sign: async (tx) => { await approve(); return signFunding(wallet, tx); },
    payTo: async (to, shannons) => {
      await approve();
      const tx = ccc.Transaction.from({ outputs: [{ lock: JsonRpcTransformers.scriptTo(to as Parameters<typeof JsonRpcTransformers.scriptTo>[0]), capacity: shannons }] });
      await tx.completeInputsByCapacity(wallet.signer);
      await tx.completeFeeBy(wallet.signer);
      return wallet.signer.sendTransaction(tx);
    },
  };
}

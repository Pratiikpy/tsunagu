import { ccc } from "@ckb-ccc/core";
import { JsonRpcTransformers, type JsonRpcTransaction } from "@ckb-ccc/core/advanced";
import { JoyId } from "@ckb-ccc/joy-id";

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
export type WalletKind = "joyid" | "dev-key";

export interface FundingSource {
  readonly fundingLockScript: unknown;
  readonly fundingLockScriptCellDeps?: unknown[];
  /** Where the pocket's money goes when it closes: back to the same wallet. */
  readonly shutdownScript: unknown;
  readonly sign: (unsignedFundingTx: unknown) => Promise<{ signed_funding_tx: unknown }>;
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
    if (network === "dev") throw new Error("JoyID works on the CKB testnet and mainnet, not on the development chain.");
    signer = new JoyId.CkbSigner(client, "Tsunagu", `${window.location.origin}/icon.svg`);
  } else {
    if (network !== "dev") throw new Error("The test wallet exists only on the development chain.");
    const r = await fetch("/api/dev/wallet-key");
    if (!r.ok) throw new Error("The development test wallet is not available");
    signer = new ccc.SignerCkbPrivateKey(client, ((await r.json()) as { key: string }).key);
  }
  if (!(await signer.isConnected())) await signer.connect();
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
  throw new Error("This wallet's address type can't fund a pocket yet. Use a JoyID wallet.");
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
  if (ours === 0) throw new Error("The funding transaction spends nothing from your wallet, so it was not signed.");
  const signed = await wallet.signer.signOnlyTransaction(tx);
  const before = JSON.stringify({ ...JsonRpcTransformers.transactionFrom(tx), witnesses: [] });
  const after = JSON.stringify({ ...JsonRpcTransformers.transactionFrom(signed), witnesses: [] });
  if (before !== after) throw new Error("Your wallet changed the funding transaction instead of only signing it, so it was not sent.");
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
    shutdownScript: script,
    sign: async (tx) => { await approve(); return signFunding(wallet, tx); },
  };
}

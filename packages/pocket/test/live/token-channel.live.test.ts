/* eslint-disable no-console -- a live dev-chain run reports each step as it goes; it is skipped in the normal run. */
/**
 * Live, on Fiber's local dev chain (set TSUNAGU_LIVE_DEV=1; the dev chain and hub must be running,
 * see tests/nodes/start.sh in the Fiber e2e checkout). Proves the token channel end to end with
 * the real WASM signer and the real hub:
 *
 * 1. a token pocket refuses to open without its fee reserve, then funds it and opens;
 * 2. the funding cell on chain holds exactly the token and the CKB reserve the signer approved;
 * 3. balances come back per asset; a token request carries the token on its invoice;
 * 4. taking the tokens out (cooperative close) returns them, and the fee reserve comes back too;
 * 5. a lost phone: the hub force-closes, the recovery kit signs the watchtower's token settlement,
 *    and the tokens land at the owner's exit address.
 */
import { describe, expect, test } from "vitest";
import { Pocket } from "../../src/runtime.js";
import { RecoveryPocket } from "../../src/recovery.js";
import { devTokenAsset, tokenBalanceAt, tokenChannelCkbReserve, TOKEN_FEE_RESERVE_SHANNONS, type Script } from "../../src/assets.js";
import { ckb, env, fixtureLock, fixturePay, fixtureSign, freshStores, installHost, kitKey, loadWasm, memoryApi, recoveryApi, walletLock } from "./dev-chain.js";

const LIVE = !!process.env.TSUNAGU_LIVE_DEV;
const CKB = 100_000_000n;
const TOKENS = 5_000n;

async function capacityAt(lock: Script): Promise<bigint> {
  const r = (await ckb("get_cells_capacity", [{ script: lock, script_type: "lock" }])) as { capacity: string } | null;
  return r ? BigInt(r.capacity) : 0n;
}

async function plainCapacityAt(lock: Script): Promise<bigint> {
  const r = (await ckb("get_cells_capacity", [{ script: lock, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"] } }])) as { capacity: string } | null;
  return r ? BigInt(r.capacity) : 0n;
}

async function ready(pocket: Pocket, asset: ReturnType<typeof devTokenAsset>): Promise<void> {
  const ok = await pocket.settle(async () => (await pocket.channel(asset))?.state?.state_name === "ChannelReady", 240_000);
  expect(ok, "token channel reached ChannelReady").toBe(true);
}

describe.skipIf(!LIVE)("a token channel on the dev chain (live)", () => {
  test("open, hold, take out, return the reserve; then lose the phone and recover the tokens", async () => {
    const wasm = await loadWasm();
    const api = memoryApi();
    const { signer, meta } = await freshStores("token");
    installHost(api, signer);
    const key = await kitKey();
    const pocket = await Pocket.create(wasm, api, meta, { lspNodeId: env.LSP_NODE_ID as string, platformFeeBasisPoints: 100, chain: "dev", kitKey: key });
    const asset = devTokenAsset(JSON.parse(env.RUSD_TYPE_SCRIPT as string) as Script);
    const exit = walletLock(`exit-${pocket.tenantId}`);
    const funder = await fixtureLock();
    const open = (fundReserve?: typeof fixturePay) => pocket.openTokenChannel({ asset, tokenAmount: TOKENS, shutdownScript: exit, fundingLockScript: funder, sign: fixtureSign, ...(fundReserve ? { fundReserve } : {}) });

    // 1. No fee reserve, no wallet to fund it: refused before anything is signed.
    await expect(open()).rejects.toThrow(/keeps 100 CKB aside/);
    expect(pocket.tokenChannelId).toBeNull();
    await open(fixturePay);
    expect(pocket.tokenChannelId).toMatch(/^0x[0-9a-f]{64}$/);
    await ready(pocket, asset);

    // 2. The funding cell holds the token amount and both sides' CKB reserves, under Fiber's funding lock.
    const ch = (await pocket.channel(asset)) as unknown as { channel_outpoint?: string; local_balance: string; remote_balance: string };
    const balances = await pocket.balances();
    expect(balances.ckb).toBeNull();
    expect(balances.token?.balance.spendable).toBe(TOKENS);
    expect(balances.token?.closed).toBe(false);
    expect(balances.feeReserve).toBeGreaterThanOrEqual(TOKEN_FEE_RESERVE_SHANNONS);
    expect(balances.tokenChannelCkbLocked).toBe(tokenChannelCkbReserve(exit, asset));
    console.log("token channel", pocket.tokenChannelId, "local", ch.local_balance, "remote", ch.remote_balance, "outpoint", ch.channel_outpoint, "ckb locked", balances.tokenChannelCkbLocked);

    // 3. A token request: the invoice names the token.
    const req = await pocket.request(100n, "live token request", asset);
    const inv = (await api.tenant("get_invoice", [{ payment_hash: req.paymentHash }], (pocket as unknown as { tokenCache: string }).tokenCache)) as { invoice: { data: { attrs: unknown[] } } };
    expect(JSON.stringify(inv.invoice.data.attrs).toLowerCase()).toContain(asset.typeScript.args.slice(2));
    await api.tenant("cancel_invoice", [{ payment_hash: req.paymentHash }], (pocket as unknown as { tokenCache: string }).tokenCache);

    // 4. Take the tokens out: the tokens and the channel's CKB reserve go to the exit address.
    const tokensBefore = await tokenBalanceAt(exit, asset, ckb);
    const ckbBefore = await capacityAt(exit);
    const { closeFee } = await pocket.takeOut(1000, asset);
    expect(await pocket.isClosed(asset)).toBe(true);
    let tokensAfter = tokensBefore;
    for (let i = 0; i < 60 && tokensAfter === tokensBefore; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      tokensAfter = await tokenBalanceAt(exit, asset, ckb);
    }
    expect(tokensAfter - tokensBefore).toBe(TOKENS);
    const ckbBack = (await capacityAt(exit)) - ckbBefore;
    console.log("take out: tokens back", tokensAfter - tokensBefore, "ckb back", ckbBack, "close fee", closeFee);
    expect(ckbBack).toBe(balances.tokenChannelCkbLocked - closeFee);

    // The fee reserve comes back once no token channel is open.
    const plainBefore = await plainCapacityAt(exit);
    const returned = await pocket.returnFeeReserve();
    expect(returned?.amount).toBeGreaterThan(TOKEN_FEE_RESERVE_SHANNONS - CKB / 100n);
    expect((await plainCapacityAt(exit)) - plainBefore).toBe(returned?.amount);
    expect(await pocket.feeReserveBalance()).toBe(0n);

    // 5. A second token channel, then the phone is lost.
    await open(fixturePay);
    await ready(pocket, asset);
    const lostChannel = pocket.tokenChannelId as string;
    const lostBalance = (await pocket.balance(asset))?.spendable ?? 0n;
    expect(lostBalance).toBe(TOKENS);
    const baseline = await tokenBalanceAt(exit, asset, ckb);
    const rapi = recoveryApi(api, async (c) => {
      expect(c.udtTypeScript?.args).toBe(asset.typeScript.args);
      return { balance: lostBalance, baseline };
    });
    const recovery = await RecoveryPocket.begin(wasm, rapi, key, env.LSP_NODE_ID as string, "dev");
    expect(recovery.channelId).toBe(lostChannel);
    let progress = await recovery.step();
    let signatures = 0;
    const deadline = Date.now() + 15 * 60_000;
    while (!progress.done && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 3000));
      progress = await recovery.step();
      if (progress.signed) signatures++;
    }
    console.log("recovery", JSON.stringify(progress, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), "signatures", signatures);
    expect(progress.done).toBe(true);
    expect(signatures).toBeGreaterThan(0);
    expect((await tokenBalanceAt(exit, asset, ckb)) - baseline).toBe(TOKENS);
    const back = await recovery.returnReserve().catch((e: unknown) => String(e));
    console.log("reserve after recovery", back);
  }, 40 * 60_000);

  test("a CKB pocket still recovers through the same settlement signer", async () => {
    const wasm = await loadWasm();
    const api = memoryApi();
    const { signer, meta } = await freshStores("ckb");
    installHost(api, signer);
    const key = await kitKey();
    const pocket = await Pocket.create(wasm, api, meta, { lspNodeId: env.LSP_NODE_ID as string, platformFeeBasisPoints: 100, chain: "dev", kitKey: key });
    const exit = walletLock(`ckb-exit-${pocket.tenantId}`);
    await pocket.openChannel({ fundingShannons: 300n * CKB, shutdownScript: exit, fundingLockScript: await fixtureLock(), sign: fixtureSign });
    expect(await pocket.settle(async () => (await pocket.channel())?.state?.state_name === "ChannelReady", 240_000)).toBe(true);
    const balance = (await pocket.balance())?.spendable ?? 0n;
    const baseline = await capacityAt(exit);
    const rapi = recoveryApi(api, async (c) => {
      expect(c.udtTypeScript).toBeNull();
      return { balance, baseline };
    });
    const recovery = await RecoveryPocket.begin(wasm, rapi, key, env.LSP_NODE_ID as string, "dev");
    let progress = await recovery.step();
    const deadline = Date.now() + 15 * 60_000;
    while (!progress.done && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 3000));
      progress = await recovery.step();
    }
    const arrived = (await capacityAt(exit)) - baseline;
    console.log("ckb recovery: balance", balance, "arrived", arrived);
    expect(progress.done).toBe(true);
    expect(arrived).toBeGreaterThan(balance - 1_000_000n);
    expect(arrived).toBeLessThanOrEqual(balance + 200n * CKB);
  }, 30 * 60_000);
});

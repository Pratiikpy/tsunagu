/**
 * Live, on the dev chain (TSUNAGU_LIVE_DEV=1), with the hub configured not to auto-accept token
 * openings: the hub's operator accepts each pocket's token opening with its own tokens, so the
 * pocket can receive.
 */
import { describe, expect, test } from "vitest";
import { Pocket } from "../../src/runtime.js";
import { devTokenAsset, sameScript, type PocketAsset, type Script } from "../../src/assets.js";
import { env, fixtureLock, fixturePay, fixtureSign, freshStores, installHost, kitKey, loadWasm, memoryApi, operator, walletLock } from "./dev-chain.js";

const LIVE = !!process.env.TSUNAGU_LIVE_DEV;
const HUB_SIDE = 20_000n;

interface Pending { channel_id: string; pubkey: string; is_acceptor: boolean; funding_udt_type_script: Script | null; remote_balance: string; local_balance: string; state: { state_name: string } }

/** What the server does: find this opening among the hub's pending inbound channels and accept it. */
async function acceptWhenPending(asset: PocketAsset, amount: bigint, tenantPubkey: string, stop: () => boolean): Promise<string | null> {
  while (!stop()) {
    const res = (await operator("list_channels", [{ only_pending: true }])) as { channels: Pending[] };
    const match = res.channels.find((c) => c.is_acceptor && c.state.state_name === "NegotiatingFunding" && BigInt(c.local_balance) === 0n
      && sameScript(c.funding_udt_type_script, asset.typeScript) && BigInt(c.remote_balance) === amount && c.pubkey === tenantPubkey);
    if (match) {
      await operator("accept_channel", [{ temporary_channel_id: match.channel_id, funding_amount: `0x${HUB_SIDE.toString(16)}` }]);
      return match.channel_id;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
}

async function tokenPocket(tag: string, amount: bigint) {
  const wasm = await loadWasm();
  const api = memoryApi();
  const { signer, meta } = await freshStores(tag);
  installHost(api, signer);
  const pocket = await Pocket.create(wasm, api, meta, { lspNodeId: env.LSP_NODE_ID as string, platformFeeBasisPoints: 100, chain: "dev", kitKey: await kitKey() });
  const asset = devTokenAsset(JSON.parse(env.RUSD_TYPE_SCRIPT as string) as Script);
  // The opening comes from the tenant's protocol key, which the operator reads from the hub.
  const tenant = (await operator("lsp_ensure_tenant", [{ tenant_id: pocket.tenantId }])) as { invoice_pubkey: string };
  let done = false;
  const accepting = acceptWhenPending(asset, amount, tenant.invoice_pubkey, () => done);
  await pocket.openTokenChannel({ asset, tokenAmount: amount, shutdownScript: walletLock(`${tag}-${pocket.tenantId}`), fundingLockScript: await fixtureLock(), sign: fixtureSign, fundReserve: fixturePay });
  done = true;
  const accepted = await accepting;
  expect(accepted).toMatch(/^0x[0-9a-f]{64}$/);
  expect(await pocket.settle(async () => (await pocket.channel(asset))?.state?.state_name === "ChannelReady", 240_000)).toBe(true);
  return { pocket, api, asset };
}

describe.skipIf(!LIVE)("the hub funds a token pocket's receiving side (live)", () => {
  test("accepted with the hub's tokens, the pocket has room to receive", async () => {
    const fan = await tokenPocket("fan", 5_000n);
    const fanView = await fan.pocket.balances();
    expect(fanView.token?.balance.spendable).toBe(5_000n);
    const fanChannel = (await fan.pocket.channel(fan.asset)) as unknown as { remote_balance: string };
    expect(BigInt(fanChannel.remote_balance)).toBe(HUB_SIDE);

    // Receiving room: a token request the hub can route into this pocket is now possible.
    const req = await fan.pocket.request(300n, "live token request", fan.asset);
    expect(req.paymentHash).toMatch(/^0x/);
  }, 30 * 60_000);
});

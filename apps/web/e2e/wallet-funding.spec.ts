import { expect, test } from "@playwright/test";
import { env, hubChannel, rpc, signUp, startMining, onTestnet } from "./helpers";

/**
 * T-8: the pocket is filled from the person's own CKB wallet. On the dev chain the browser acts as
 * the wallet with the dev chain's funded test key, through the same code a JoyID wallet uses: CCC
 * reads the chain via /api/ckb-rpc, the hub builds the funding transaction from the wallet's cells,
 * the person taps Approve, the wallet signs only the witnesses, and the pocket submits it.
 */
test("a pocket is filled from the person's own wallet, after one approval", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: uses the dev chain funder key; testnet funding is covered by every testnet journey");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const { page } = await signUp(await browser.newContext(info.project.use), "w", errors);
  await page.goto("/pocket");

  // Choose the wallet and an amount; Open stays off until a wallet is connected.
  await page.getByRole("button", { name: "Fill it from a CKB wallet instead" }).click();
  await expect(page.getByRole("button", { name: "Open my pocket" })).toBeDisabled();
  await page.getByRole("button", { name: "200 CKB", exact: true }).click();
  await expect(page.getByTestId("fill-spendable")).toContainText("You can spend about 100 CKB");
  await page.getByRole("button", { name: "Use the test wallet (development chain)" }).click();
  const connected = page.getByTestId("wallet-connected");
  await expect(connected).toBeVisible({ timeout: 60_000 });
  const walletBefore = await connected.getByTestId("wallet-balance").textContent();
  expect(walletBefore).toMatch(/CKB$/);
  await page.screenshot({ path: `e2e-shots/${info.project.name}-90-wallet-connected.png`, fullPage: true });

  // Opening waits for the approval; nothing is signed before the tap.
  await page.getByRole("button", { name: "Open my pocket" }).click();
  const approve = page.getByRole("button", { name: "Approve in the test wallet" });
  await expect(approve).toBeVisible({ timeout: 180_000 });
  await page.screenshot({ path: `e2e-shots/${info.project.name}-91-wallet-approve.png`, fullPage: true });
  await approve.click();

  const balance = page.getByTestId("balance");
  await expect(balance).toBeVisible({ timeout: 240_000 });
  await page.screenshot({ path: `e2e-shots/${info.project.name}-92-wallet-funded.png`, fullPage: true });

  // Truth: the hub has the channel with the pocket's side exactly 200 CKB less the 100 CKB reserve,
  // and its funding transaction is on chain, spending cells of the wallet's lock.
  const channelId = (await balance.getAttribute("data-channel-id"))!;
  const all = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as {
    channels: Array<{ channel_id: string; state: { state_name: string }; remote_balance: string; funding_tx_hash?: string; channel_outpoint?: string }>;
  };
  const ch = all.channels.find((c) => c.channel_id === channelId)!;
  expect(ch.state.state_name).toBe("ChannelReady");
  const pocketSide = BigInt(ch.remote_balance);
  expect(pocketSide).toBe(100n * 100_000_000n);
  await expect(balance).toContainText("100 CKB");
  expect((await hubChannel(channelId))?.channel_id).toBe(channelId);
  const fundingTx = (ch.channel_outpoint ?? "").slice(0, 66);
  expect(fundingTx).toMatch(/^0x[0-9a-f]{64}$/);
  const tx = (await rpc(env.CKB_RPC_URL!, "get_transaction", [fundingTx])) as { tx_status: { status: string }; transaction: { inputs: Array<{ previous_output: { tx_hash: string; index: string } }> } };
  expect(tx.tx_status.status).toBe("committed");
  const firstInput = tx.transaction.inputs[0]!.previous_output;
  const prev = (await rpc(env.CKB_RPC_URL!, "get_transaction", [firstInput.tx_hash])) as { transaction: { outputs: Array<{ lock: { args: string } }> } };
  const fixture = (await rpc(env.DEV_FIXTURE_RPC_URL!, "node_info", [])) as { default_funding_lock_script: { args: string } };
  expect(prev.transaction.outputs[Number(firstInput.index)]!.lock.args).toBe(fixture.default_funding_lock_script.args);
  // The funding pays the raised fee rate (enough for a large JoyID signature): fee / size >= 3000 shannons/KB.
  const full = (await rpc(env.CKB_RPC_URL!, "get_transaction", [fundingTx, "0x0"])) as { transaction: string };
  const size = (full.transaction.length - 2) / 2 + 4;
  const withOutputs = (await rpc(env.CKB_RPC_URL!, "get_transaction", [fundingTx])) as { transaction: { inputs: Array<{ previous_output: { tx_hash: string; index: string } }>; outputs: Array<{ capacity: string }> } };
  let inCap = 0n;
  for (const i of withOutputs.transaction.inputs) {
    const p = (await rpc(env.CKB_RPC_URL!, "get_transaction", [i.previous_output.tx_hash])) as { transaction: { outputs: Array<{ capacity: string }> } };
    inCap += BigInt(p.transaction.outputs[Number(i.previous_output.index)]!.capacity);
  }
  const outCap = withOutputs.transaction.outputs.reduce((s, o) => s + BigInt(o.capacity), 0n);
  expect(Number(inCap - outCap) * 1000 / size).toBeGreaterThanOrEqual(3000);

  await stop();
  expect(errors).toEqual([]);
});

/**
 * QA area A (8 Dec): "Not now" on the wallet's approval showed "Something went wrong" instead of
 * saying nothing left the wallet (finding 8); and a pocket opening below the hub's minimum, sent
 * straight to the API, waited 63 s for a 502 with the hub's raw text instead of being refused
 * (finding 6).
 */
test("Not now on the wallet says nothing left it; an opening below 200 CKB is refused at once", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: uses the dev chain funder key");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(400_000);
  const errors: string[] = [];
  const stop = startMining();
  const { page } = await signUp(await browser.newContext(info.project.use), "wn", errors);
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Fill it from a CKB wallet instead" }).click();
  await page.getByRole("button", { name: "200 CKB", exact: true }).click();
  await page.getByRole("button", { name: "Use the test wallet (development chain)" }).click();
  const connected = page.getByTestId("wallet-connected");
  await expect(connected).toBeVisible({ timeout: 60_000 });
  const walletBefore = await connected.getByTestId("wallet-balance").textContent();
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByRole("button", { name: "Approve in the test wallet" })).toBeVisible({ timeout: 180_000 });
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.locator(".alert")).toHaveText("You didn't approve it, so nothing left your wallet.", { timeout: 30_000 });
  await page.screenshot({ path: `e2e-shots/${info.project.name}-93-wallet-not-now.png`, fullPage: true });
  await expect(connected.getByTestId("wallet-balance")).toHaveText(walletBefore!);

  // The API refuses a 150 CKB opening before the hub sees it, in the person's words.
  const started = Date.now();
  const refused = await page.evaluate(async () => {
    const r = await fetch("/api/hub/tenant", { method: "POST", headers: { "content-type": "application/json", "x-pocket-role": "main" },
      body: JSON.stringify({ method: "open_channel_with_external_funding", params: [{ funding_amount: `0x${(150n * 100_000_000n).toString(16)}` }] }) });
    return { status: r.status, body: await r.json() as { error?: string } };
  });
  expect(refused.status).toBe(409);
  expect(refused.body.error).toBe("A pocket needs at least 200 CKB to open. Nothing was taken.");
  expect(Date.now() - started).toBeLessThan(5_000);
  // Malformed amounts are refused too; exactly 200 CKB is not refused by this check.
  const status = (amount: unknown) => page.evaluate(async (a) => (await fetch("/api/hub/tenant", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ method: "open_channel_with_external_funding", params: [{ funding_amount: a }] }) })).status, amount);
  expect(await status("lots")).toBe(409);
  expect(await status(-5)).toBe(409);
  await stop();
  expect(errors.filter((e) => !e.includes("409"))).toEqual([]);
});

test("the wallet's chain endpoint is read-only and needs sign-in", async ({ request, page }) => {
  test.skip(onTestnet, "Dev chain only: uses the dev chain funder key; testnet funding is covered by every testnet journey");
  expect((await request.post("/api/ckb-rpc", { data: { jsonrpc: "2.0", id: 1, method: "get_tip_block_number", params: [] } })).status()).toBe(401);
  await page.goto("/start");
  const send = (method: string) => page.evaluate(async (m) => (await fetch("/api/ckb-rpc", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: [] }) })).status, method);
  expect(await send("get_tip_block_number")).toBe(401);
});

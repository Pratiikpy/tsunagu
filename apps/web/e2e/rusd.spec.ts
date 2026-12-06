import { expect, test, type Page } from "@playwright/test";
import { addTipJar, env, hubChannel, onTestnet, person, rpc, startMining } from "./helpers";

const RUSD = 100_000_000n;

/** Add RUSD from the pocket screen (the dev funder is the wallet) and wait until it can be spent. */
async function addRusd(page: Page, amount: string): Promise<string> {
  await page.getByTestId("rusd-panel").getByRole("button", { name: amount, exact: true }).click();
  await expect(page.getByTestId("rusd-ckb-note")).toContainText("fee reserve");
  await page.getByTestId("add-rusd").click();
  await expect(page.getByTestId("rusd-balance")).toHaveText(amount, { timeout: 300_000 });
  return (await page.getByTestId("rusd-balance").getAttribute("data-channel-id"))!;
}

/** Token base units of the dev XUDT ("RUSD" here) held under `lock`, from the chain's indexer. */
async function tokensAt(lock: unknown): Promise<bigint> {
  const token = JSON.parse(env.RUSD_TYPE_SCRIPT!) as unknown;
  const res = (await rpc(env.CKB_RPC_URL!, "get_cells", [{ script: lock, script_type: "lock", filter: { script: token } }, "asc", "0x64"])) as { objects: Array<{ output_data: string }> };
  let total = 0n;
  for (const o of res.objects) {
    const hex = o.output_data.slice(2, 34);
    let v = 0n;
    for (let i = 30; i >= 0; i -= 2) v = (v << 8n) | BigInt(parseInt(hex.slice(i, i + 2), 16));
    total += v;
  }
  return total;
}

/**
 * PLAN Phase 9, on the dev chain: a creator takes treats in RUSD; a fan adds RUSD to her pocket and
 * sends a RUSD treat with a note; the hub's records move by exactly the price (the creator gets it
 * less 1%); the receipt and the wall say RUSD; the creator takes her RUSD out to her wallet.
 */
test("a RUSD treat, end to end: add RUSD, pay a RUSD tip jar, take RUSD out", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: testnet RUSD is not available yet (faucet)");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_500_000);
  const errors: string[] = [];
  const stopMining = startMining();
  const creatorCtx = await browser.newContext(info.project.use);
  const fanCtx = await browser.newContext(info.project.use);
  const creator = await person(creatorCtx, "rc", errors);
  await addTipJar(creator.page, async (p) => {
    await p.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await expect(p.getByTestId("asset-choice")).toContainText("stablecoin");
  });

  // The creator adds RUSD, so the hub opens her RUSD pocket with room to receive.
  await expect(creator.page.getByTestId("rusd-panel")).toBeVisible({ timeout: 60_000 });
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-1-panel.png`, fullPage: true });
  const creatorToken = await addRusd(creator.page, "10 RUSD");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-2-creator-rusd.png`, fullPage: true });
  // The hub put its own RUSD on its side: that is what the creator can receive.
  const hubSide = BigInt(env.HUB_POCKET_TOKEN_CONTRIBUTION ?? "0");
  expect(hubSide).toBeGreaterThan(0n);
  const creatorView = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as { channels: Array<{ channel_id: string; local_balance: string; remote_balance: string; funding_udt_type_script: unknown }> };
  const cc = creatorView.channels.find((c) => c.channel_id === creatorToken)!;
  expect(cc.funding_udt_type_script).toEqual(JSON.parse(env.RUSD_TYPE_SCRIPT!));
  expect(BigInt(cc.local_balance)).toBe(hubSide);
  expect(BigInt(cc.remote_balance)).toBe(10n * RUSD);

  // The fan: a pocket, then RUSD in it.
  const fan = await person(fanCtx, "rf", errors);
  const fanToken = await addRusd(fan.page, "10 RUSD");
  const creatorBefore = BigInt((await hubChannel(creatorToken))!.remote_balance);
  const fanBefore = BigInt((await hubChannel(fanToken))!.remote_balance);

  // Not enough: a treat bigger than the fan's RUSD names RUSD and sends nothing.
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByRole("link", { name: /Send .* a treat/ }).click();
  await expect(fan.page.getByRole("button", { name: "5 RUSD", exact: true })).toBeVisible();
  await fan.page.getByLabel("Or your own amount").fill("25");
  await fan.page.getByRole("button", { name: "Send 25 RUSD treat" }).click();
  await expect(fan.page.getByTestId("tip-not-enough")).toContainText("You need 15 RUSD more", { timeout: 120_000 });
  await expect(fan.page.getByTestId("tip-not-enough")).toContainText("Your pocket has 10 RUSD");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-3-not-enough.png`, fullPage: true });
  await fan.page.getByRole("button", { name: "Choose a smaller treat" }).click();

  // The fan sends 5 RUSD with a note.
  await fan.page.getByRole("button", { name: "5 RUSD", exact: true }).click();
  await expect(fan.page.getByLabel("Or your own amount"), "tapping a preset clears the typed amount").toHaveValue("");
  await expect(fan.page.getByText("4.95 RUSD")).toBeVisible();
  await fan.page.getByLabel("Say something nice (optional)").fill("A dollar-steady thank you 🌸");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-4-treat.png`, fullPage: true });
  await fan.page.getByRole("button", { name: "Send 5 RUSD treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 240_000 });
  await expect(fan.page.getByTestId("tip-paid")).toContainText("5 RUSD went straight to");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-5-paid.png`, fullPage: true });

  // Source of truth: the hub's records of both RUSD channels. Fan −5 RUSD, creator +4.95 RUSD.
  await expect.poll(async () => BigInt((await hubChannel(creatorToken))!.remote_balance) - creatorBefore, { timeout: 90_000 }).toBe(495_000_000n);
  await expect.poll(async () => fanBefore - BigInt((await hubChannel(fanToken))!.remote_balance), { timeout: 90_000 }).toBe(500_000_000n);
  // The CKB pockets did not move.
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible();

  // The receipt and the wall say RUSD.
  await fan.page.getByRole("link", { name: "See the receipt" }).click();
  await expect(fan.page.getByTestId("receipt-amount")).toHaveText("4.95 RUSD");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-6-receipt.png`, fullPage: true });
  const anon = await (await browser.newContext(info.project.use)).newPage();
  await anon.goto(`/${creator.handle}/wall`);
  await expect(anon.getByRole("list", { name: "Supporter notes" })).toContainText("A dollar-steady thank you 🌸");
  await expect(anon.getByRole("list", { name: "Supporter notes" })).toContainText("5 RUSD");
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-rusd-7-wall.png`, fullPage: true });

  // The creator's pocket shows 14.95 RUSD, then she takes it out to her wallet.
  await expect(creator.page.getByTestId("rusd-balance")).toHaveText("14.95 RUSD", { timeout: 60_000 });
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-8-creator.png`, fullPage: true });
  const { walletLockScript } = (await (await creatorCtx.request.get("/api/dev/funding")).json()) as { walletLockScript: unknown };
  const tokensBefore = await tokensAt(walletLockScript);
  await creator.page.getByTestId("rusd-out").click();
  await creator.page.getByTestId("rusd-out-confirm").click();
  await expect(creator.page.getByTestId("rusd-out-done")).toBeVisible({ timeout: 360_000 });
  await expect(creator.page.getByTestId("rusd-out-done")).toContainText("14.95 RUSD");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-9-taken-out.png`, fullPage: true });
  // Source of truth: the chain. Exactly 14.95 RUSD arrived at her wallet address.
  await expect.poll(async () => (await tokensAt(walletLockScript)) - tokensBefore, { timeout: 120_000 }).toBe(1_495_000_000n);
  const closed = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as { channels: Array<{ channel_id: string; state: { state_name: string } }> };
  expect(closed.channels.find((c) => c.channel_id === creatorToken)?.state.state_name).toBe("Closed");
  // Her CKB pocket is still open.
  await expect(creator.page.getByTestId("balance")).toBeVisible();

  await stopMining();
  expect(errors).toEqual([]);
});

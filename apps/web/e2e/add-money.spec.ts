import { expect, test } from "@playwright/test";
import { addTipJar, env, hubChannel, onTestnet, person, rpc, startMining } from "./helpers";

type Channels = { channels: Array<{ channel_id: string; remote_balance: string; state: { state_name: string } }> };

/** ADR-16: adding money moves the pocket to a bigger one, and the bigger pocket pays. */
test("adding money moves the pocket to a bigger one that can pay", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stopMining = startMining();
  const fanCtx = await browser.newContext(info.project.use);
  const creatorCtx = await browser.newContext(info.project.use);
  const fan = await person(fanCtx, "a", errors);
  const creator = await person(creatorCtx, "b", errors);
  await addTipJar(creator.page);
  const oldChannel = (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))!;

  await fan.page.goto("/pocket/add");
  await fan.page.getByRole("button", { name: "Check my pocket" }).click();
  await expect(fan.page.getByTestId("add-current")).toHaveText("400 CKB", { timeout: 60_000 });
  await fan.page.getByRole("button", { name: "200 CKB", exact: true }).click();
  await expect(fan.page.getByTestId("add-total")).toHaveText("600 CKB");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-14-add-money.png`, fullPage: true });
  // Off the dev chain the extra money comes from a wallet: connect one, then approve once.
  if (onTestnet) {
    await fan.page.getByRole("button", { name: "Use a QA test wallet (testnet)" }).click();
    await expect(fan.page.getByTestId("wallet-connected")).toBeVisible({ timeout: 120_000 });
  }
  await fan.page.getByRole("button", { name: "Add 200 CKB" }).click();
  if (onTestnet) await fan.page.getByRole("button", { name: "Approve in the test wallet" }).click({ timeout: 600_000 });
  await expect(fan.page.getByTestId("add-done")).toContainText("600 CKB", { timeout: 600_000 });
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-15-added.png`, fullPage: true });

  // Source of truth: the hub closed the old channel and holds a new one with 600 CKB on the fan's side.
  const all = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as Channels;
  expect(all.channels.find((c) => c.channel_id === oldChannel)?.state.state_name).toBe("Closed");
  await fan.page.goto("/pocket");
  await fan.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(fan.page.getByTestId("balance")).toContainText("600 CKB", { timeout: 120_000 });
  const newChannel = (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  expect(newChannel).not.toBe(oldChannel);
  expect(BigInt((await hubChannel(newChannel))!.remote_balance)).toBe(60_000_000_000n);

  // The bigger pocket pays: a 10 CKB treat to the creator.
  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "10 CKB", exact: true }).click();
  await fan.page.getByRole("button", { name: "Send 10 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
  await expect.poll(async () => 60_000_000_000n - BigInt((await hubChannel(newChannel))!.remote_balance), { timeout: 60_000 }).toBe(1_000_000_000n);

  await stopMining();
  expect(errors).toEqual([]);
});

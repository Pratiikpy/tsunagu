import { expect, test } from "@playwright/test";
import { env, hubChannel, onTestnet, rpc, startMining } from "./helpers";
import { rusdPerson, tokensAt } from "./rusd-helpers";

/**
 * Taking everything out of a pocket that holds RUSD (final audit, 7 Dec): the take-out closed the
 * CKB channel only, left the RUSD channel open on the hub (5 RUSD, its 181 CKB and the 100 CKB fee
 * reserve), and the pocket then said "Its money went back to your wallet" with no RUSD card.
 */
type HubView = { state: { state_name: string } };
const stateOf = async (channel: string) => ((await hubChannel(channel)) as unknown as HubView | undefined)?.state.state_name;

test.describe("taking everything out of a pocket that holds RUSD (dev chain)", () => {
  test.skip(onTestnet, "Dev chain only: testnet RUSD is not available yet (faucet)");

  test("take everything out closes both channels and both come back to the wallet", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(1_500_000);
    const errors: string[] = [];
    const stop = startMining();
    const fan = await rusdPerson(browser, info, "to", errors, "10 RUSD");
    const { walletLockScript } = (await (await fan.page.request.get("/api/dev/funding")).json()) as { walletLockScript: unknown };
    const tokensBefore = await tokensAt(walletLockScript);

    await fan.page.goto("/pocket/out");
    await fan.page.getByRole("button", { name: "Check my pocket" }).click();
    await expect(fan.page.getByTestId("takeout-amount")).toHaveText("400 CKB", { timeout: 60_000 });
    await expect(fan.page.getByTestId("takeout-rusd")).toHaveText("10 RUSD");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-out-1-both.png`, fullPage: true });
    await fan.page.getByRole("button", { name: "Take out 400 CKB and 10 RUSD and close my pocket" }).click();
    await expect(fan.page.getByTestId("takeout-done")).toBeVisible({ timeout: 600_000 });
    await expect(fan.page.getByTestId("takeout-done")).toContainText("10 RUSD");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-out-2-done.png`, fullPage: true });

    // Source of truth: the hub closed both channels, and the chain shows the 10 RUSD at the wallet.
    await expect.poll(async () => stateOf(fan.channel), { timeout: 180_000 }).toBe("Closed");
    await expect.poll(async () => stateOf(fan.ckb), { timeout: 180_000 }).toBe("Closed");
    await expect.poll(async () => (await tokensAt(walletLockScript)) - tokensBefore, { timeout: 120_000 }).toBe(1_000_000_000n);

    // The pocket now says it is closed, and nothing is left behind.
    await fan.page.goto("/pocket");
    await fan.page.getByRole("button", { name: "Open my pocket" }).click();
    await expect(fan.page.getByTestId("pocket-closed")).toContainText("This pocket is closed", { timeout: 120_000 });
    await expect(fan.page.getByTestId("rusd-panel")).toHaveCount(0);
    await stop();
    expect(errors).toEqual([]);
  });

  test("a closed CKB pocket that still holds RUSD says so, offers it out, and a reopened pocket shows it", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(1_500_000);
    const errors: string[] = [];
    const stop = startMining();
    const fan = await rusdPerson(browser, info, "tr", errors, "10 RUSD");
    // The CKB channel alone closes (as an older take-out did): the hub closes it on chain.
    await rpc(env.HUB_RPC_URL!, "shutdown_channel", [{ channel_id: fan.ckb, force: true }], env.LSP_OPERATOR_TOKEN);
    await expect.poll(async () => stateOf(fan.ckb), { timeout: 180_000 }).toMatch(/Closed|ShuttingDown/);

    // The pocket learns of the close from its own view of the channel, a moment after the hub.
    await expect.poll(async () => {
      await fan.page.goto("/pocket");
      await fan.page.getByRole("button", { name: "Open my pocket" }).click();
      await expect(fan.page.getByTestId("pocket-closed").or(fan.page.getByTestId("balance"))).toBeVisible({ timeout: 120_000 });
      return fan.page.getByTestId("pocket-closed").isVisible();
    }, { timeout: 600_000, intervals: [10_000] }).toBe(true);
    await expect(fan.page.getByTestId("pocket-closed")).toContainText("Your RUSD is still here");
    await expect(fan.page.getByTestId("rusd-balance")).toHaveText("10 RUSD");
    await expect(fan.page.getByTestId("rusd-out")).toBeVisible();
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-out-3-ckb-closed.png`, fullPage: true });

    // A new CKB pocket opens beside it, and the RUSD is still shown.
    await fan.page.getByRole("button", { name: "Set up a new pocket" }).click();
    await expect(fan.page.getByTestId("balance")).toBeVisible({ timeout: 300_000 });
    await expect(fan.page.getByTestId("rusd-balance")).toHaveText("10 RUSD", { timeout: 60_000 });
    expect(await fan.page.getByTestId("rusd-balance").getAttribute("data-channel-id")).toBe(fan.channel);
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-out-4-reopened.png`, fullPage: true });
    await stop();
    expect(errors).toEqual([]);
  });
});

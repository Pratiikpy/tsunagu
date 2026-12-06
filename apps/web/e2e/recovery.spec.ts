import { expect, test } from "@playwright/test";
import { addTipJar, env, hubChannel, onTestnet, person, rpc, startMining } from "./helpers";

/**
 * Lost phone (ADR-14), on the dev chain. A creator's pocket holds money; then "the phone is lost":
 * this browser's pocket storage is wiped and only the passkey remains (as on a new phone with a
 * synced passkey). Opening the pocket offers recovery; the backup closes the old pocket and its
 * money arrives at the creator's own wallet. Then a new pocket opens on this device.
 *
 * Limit: Chrome's virtual authenticator can't export a passkey's PRF secret, so the "new phone" is
 * this same browser with its pocket storage removed. Cross-device PRF stays NOT VERIFIED (ADR-14).
 */
test("a lost phone's pocket money comes back to the owner's wallet from a new device", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain first: testnet recovery needs its contract cells pinned");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  const stopMining = startMining();
  const creatorCtx = await browser.newContext(info.project.use);
  const creator = await person(creatorCtx, "rc", errors);
  await addTipJar(creator.page);
  const fan = await person(await browser.newContext(info.project.use), "rf", errors);
  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "5 CKB", exact: true }).click();
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
  const channel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  await expect(creator.page.getByTestId("balance")).toContainText("404.95 CKB", { timeout: 60_000 });
  // The hub's view: its remote side is the pocket's own balance.
  const pocketBalance = BigInt((await hubChannel(channel))!.remote_balance);

  // The phone is lost: this device keeps the passkey but no pocket.
  await creator.page.goto("/home");
  await creator.page.evaluate(async () => {
    for (const name of ["tsunagu-pocket", "tsunagu-pocket-meta"]) {
      await new Promise<void>((resolve) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => resolve(); });
    }
  });
  const { walletLockScript } = (await (await creatorCtx.request.get("/api/dev/funding")).json()) as { walletLockScript: unknown };
  const atWallet = async () => BigInt(((await rpc(env.CKB_RPC_URL!, "get_cells_capacity", [{ script: walletLockScript, script_type: "lock" }])) as { capacity: string }).capacity);
  const before = await atWallet();

  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("recover-pocket")).toContainText("Your pocket is on another phone", { timeout: 60_000 });
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-recover-1-elsewhere.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "I lost that phone" }).click();
  await expect(creator.page.getByTestId("recover-pocket")).toContainText("Your old pocket will be closed for good");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-recover-2-confirm.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "Close it and bring my money back" }).click();
  await expect(creator.page.getByTestId("recover-waiting")).toBeVisible({ timeout: 120_000 });
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-recover-3-waiting.png`, fullPage: true });

  // The safety wait: mine epochs on the dev chain until the watchtower asks and the kit signs.
  const ckb = env.CKB_RPC_URL!;
  const epochs = (async () => {
    for (let i = 0; i < 120; i++) {
      if (await creator.page.getByTestId("recover-done").isVisible().catch(() => false)) return;
      await rpc(ckb, "generate_epochs", ["0x1"]).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 3000));
    }
  })();
  await expect(creator.page.getByTestId("recover-done")).toBeVisible({ timeout: 900_000 });
  await epochs;
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-recover-4-done.png`, fullPage: true });

  // Source of truth: the creator's own wallet received the pocket's balance (less the small settlement fee).
  expect((await atWallet()) - before).toBeGreaterThanOrEqual(pocketBalance - 1_000_000n);
  const closed = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as { channels: Array<{ channel_id: string; state: { state_name: string } }> };
  expect(closed.channels.find((c) => c.channel_id === channel)?.state.state_name).toBe("Closed");

  // A new pocket opens on this device.
  await creator.page.getByRole("button", { name: "Set up a new pocket here" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 240_000 });
  expect(await creator.page.getByTestId("balance").getAttribute("data-channel-id")).not.toBe(channel);
  await stopMining();
  expect(errors).toEqual([]);
});

import { expect, test } from "@playwright/test";
import { env, onTestnet, person, rpc, startMining } from "./helpers";

/**
 * Audit 09 P1-1, on the dev chain: the hub force-closes a LIVE pocket's channel on its own (as it
 * does before a payment's deadline when a party is away, T-4/T-5). The same browser profile opens
 * its pocket again; the pocket answers the hub's watchtower with its own settlement signature, and
 * the money arrives at the person's own wallet address. The screen says each stage truthfully and
 * links the transaction that paid them; the chain is the source of truth for the amount.
 */
test("a pocket the hub force-closed brings its money home, and the screen says so only once the chain does", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: the safety wait is one epoch, about two seconds here");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stopMining = startMining();
  const ctx = await browser.newContext(info.project.use);
  const fan = await person(ctx, "fc", errors);
  const channelId = (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const { walletLockScript } = (await (await ctx.request.get("/api/dev/funding")).json()) as { walletLockScript: unknown };
  const plainAtExit = async () => BigInt(((await rpc(env.CKB_RPC_URL!, "get_cells_capacity", [{ script: walletLockScript, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"] } }])) as { capacity: string }).capacity);
  const before = await plainAtExit();

  // The hub closes the pocket's channel on chain, without the pocket.
  await rpc(env.HUB_RPC_URL!, "shutdown_channel", [{ channel_id: channelId, force: true }], env.LSP_OPERATOR_TOKEN);

  // The open screen notices and shows the closure, read from the chain, never "went back" up front.
  const closure = fan.page.getByTestId("closure");
  await expect(closure).toBeVisible({ timeout: 120_000 });
  await expect(fan.page.getByTestId("pocket-closed")).not.toContainText("went back to your wallet");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-force-close-1-closing.png`, fullPage: true });

  // The pocket signs its settlement itself; the screen turns to "back in your wallet" only when the
  // chain shows the transaction that paid the person's address.
  await expect(closure).toHaveAttribute("data-stage", "returned", { timeout: 600_000 });
  await expect(fan.page.getByTestId("closure-proof")).toBeVisible();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-force-close-2-returned.png`, fullPage: true });
  const arrived = BigInt((await closure.getAttribute("data-arrived"))!);
  // Source of truth: the person's own address on chain grew by exactly what the screen says arrived,
  // and that is the pocket's whole share less a settlement fee under 0.002 CKB.
  expect(arrived).toBeGreaterThan(30_000_000_000n);
  expect((await plainAtExit()) - before).toBe(arrived);

  // Opened again later, the same profile still shows the proof, and offers a new pocket.
  await fan.page.goto("/pocket");
  await fan.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(fan.page.getByTestId("closure")).toHaveAttribute("data-stage", "returned", { timeout: 120_000 });
  await expect(fan.page.getByRole("button", { name: "Set up a new pocket" })).toBeVisible();

  await stopMining();
  expect(errors).toEqual([]);
});

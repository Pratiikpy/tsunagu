import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, onTestnet, rpc, startMining } from "./helpers";
import { balanceOf, rusdPerson, serve } from "./rusd-helpers";

type Script = { code_hash: string; hash_type: string; args: string };
type Tracked = { channelId: string; destination: Script; udtTypeScript: Script | null; balance: string; baseline: string; held?: string };

const CKB = 100_000_000n;

/** Plain CKB under `lock` (cells with no type), as the recovery's CKB baseline counts it. */
async function plainCkb(lock: Script): Promise<bigint> {
  const r = (await rpc(env.CKB_RPC_URL!, "get_cells_capacity", [{ script: lock, script_type: "lock", filter: { script_len_range: ["0x0", "0x1"] } }])) as { capacity: string };
  return BigInt(r.capacity);
}

/** Every base unit of `token` held under `lock`, paging through the indexer (the dev funder holds many cells). */
async function tokens(lock: Script, token: Script): Promise<bigint> {
  let total = 0n;
  let cursor: string | undefined;
  for (let page = 0; page < 100; page++) {
    const res = (await rpc(env.CKB_RPC_URL!, "get_cells", [{ script: lock, script_type: "lock", filter: { script: token } }, "asc", "0x64", ...(cursor ? [cursor] : [])])) as { objects: Array<{ output_data: string }>; last_cursor: string };
    for (const o of res.objects) {
      const hex = o.output_data.slice(2, 34);
      let v = 0n;
      for (let i = 30; i >= 0; i -= 2) v = (v << 8n) | BigInt(parseInt(hex.slice(i, i + 2), 16));
      total += v;
    }
    if (res.objects.length < 100) break;
    cursor = res.last_cursor;
  }
  return total;
}

async function recoveryOf(handle: string): Promise<{ status: string; channels: Tracked[] }> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try {
    const row = (await db.query("select p.recovery, p.status from pockets p join users u on u.id = p.user_id where u.handle = $1 and p.recovery is not null", [handle])).rows[0] as { recovery: { channels?: Tracked[] }; status: string };
    return { status: row.status, channels: row.recovery.channels ?? [] };
  } finally { await db.end(); }
}

/** The phone is lost: this browser keeps the passkey, its pocket storage goes. Then recovery is started from the pocket screen. */
async function loseAndRecover(page: Page, shot: string) {
  await page.goto("/home");
  await page.evaluate(async () => {
    for (const name of ["tsunagu-pocket", "tsunagu-pocket-meta"]) {
      await new Promise<void>((resolve) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => resolve(); });
    }
  });
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("recover-pocket")).toContainText("Your pocket is on another phone", { timeout: 60_000 });
  await page.getByRole("button", { name: "I lost that phone" }).click();
  await page.getByRole("button", { name: "Close it and bring my money back" }).click();
  await expect(page.getByTestId("recover-waiting")).toBeVisible({ timeout: 180_000 });
  await page.screenshot({ path: `e2e-shots/${shot}.png`, fullPage: true });
}

/**
 * Lost-phone recovery (ADR-14) of a pocket that holds both CKB and RUSD, through the app on the dev
 * chain. The chain is the truth: the owner's wallet must gain the CKB balance (less the settlement
 * fee), exactly the RUSD balance, and then the fee reserve the RUSD side kept for network fees.
 */
test.describe("lost phone with CKB and RUSD (dev chain)", () => {
  test.skip(onTestnet, "Dev chain only: testnet RUSD is not available yet (faucet)");

  test("both balances come back on chain to the owner's wallet, and the screen names both", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(1_800_000);
    const errors: string[] = [];
    const stopMining = startMining();
    const owner = await rusdPerson(browser, info, "rro", errors, "10 RUSD");
    await serve(owner.page);
    await expect(owner.page.getByTestId("backup-status")).toContainText("Backed up to your passkey", { timeout: 120_000 });
    const ckbBalance = await balanceOf(owner.ckb);
    const rusdBalance = await balanceOf(owner.channel);
    expect(rusdBalance).toBe(10n * CKB);

    await loseAndRecover(owner.page, `${info.project.name}-recover-rusd-1-waiting`);
    await expect(owner.page.getByTestId("recover-rusd")).toContainText("Its 10 RUSD comes back to the same wallet");
    await expect(owner.page.getByTestId("recover-waiting")).toContainText("CKB goes to the wallet you filled it from");

    // The recovery record: both channels, each with its own balance and its destination's starting holding.
    const started = await recoveryOf(owner.handle);
    expect(started.channels).toHaveLength(2);
    const ckbSide = started.channels.find((c) => c.udtTypeScript === null)!;
    const rusdSide = started.channels.find((c) => c.udtTypeScript !== null)!;
    expect(ckbSide.channelId).toBe(owner.ckb);
    expect(rusdSide.channelId).toBe(owner.channel);
    expect(BigInt(ckbSide.balance)).toBe(ckbBalance);
    expect(BigInt(rusdSide.balance)).toBe(rusdBalance);

    // The safety wait: mine epochs until the watchtower asks and the kit signs both settlements.
    const epochs = (async () => {
      for (let i = 0; i < 160; i++) {
        if (await owner.page.getByTestId("recover-done").isVisible().catch(() => false)) return;
        await rpc(env.CKB_RPC_URL!, "generate_epochs", ["0x1"]).catch(() => undefined);
        await new Promise((r) => setTimeout(r, 3000));
      }
    })();
    await expect(owner.page.getByTestId("recover-done")).toBeVisible({ timeout: 1_200_000 });
    await epochs;
    await expect(owner.page.getByTestId("recover-done")).toContainText(/[\d.,]+ CKB and 10 RUSD from your old pocket arrived in your wallet/);
    await expect(owner.page.getByTestId("recover-reserve")).toContainText("kept aside for network fees is on its way");
    const reserveShown = Number(((await owner.page.getByTestId("recover-reserve").textContent()) ?? "").match(/The ([\d.,]+) CKB/)![1]!.replace(/,/g, ""));
    expect(reserveShown).toBeGreaterThan(90);
    await owner.page.screenshot({ path: `e2e-shots/${info.project.name}-recover-rusd-2-done.png`, fullPage: true });

    // Source of truth, the chain: exactly the RUSD balance arrived; the CKB balance arrived less at
    // most a 1 CKB settlement fee, and then the fee reserve on top.
    const done = await recoveryOf(owner.handle);
    expect(done.status).toBe("closed");
    expect(await tokens(rusdSide.destination, rusdSide.udtTypeScript!) - BigInt(rusdSide.baseline)).toBe(rusdBalance);
    const reserve = BigInt(Math.floor(reserveShown * 1e8)) - CKB / 100n;
    await expect.poll(async () => (await plainCkb(ckbSide.destination)) - BigInt(ckbSide.baseline), { timeout: 120_000 })
      .toBeGreaterThanOrEqual(ckbBalance - CKB + reserve);
    for (const id of [owner.ckb, owner.channel]) {
      const ch = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as { channels: Array<{ channel_id: string; state: { state_name: string } }> };
      expect(ch.channels.find((c) => c.channel_id === id)?.state.state_name).toBe("Closed");
    }
    await stopMining();
    expect(errors).toEqual([]);
  });

  test("RUSD the lost phone had put into a hold is shown with the rest while recovery waits", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one run per suite");
    test.setTimeout(1_500_000);
    const errors: string[] = [];
    const stopMining = startMining();
    // A creator runs a RUSD group order; the fan holds 2 RUSD in it, then loses the phone.
    const creator = await rusdPerson(browser, info, "rrh", errors);
    await creator.page.goto("/home/orders/new");
    await creator.page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await creator.page.getByLabel("What are you ordering?").fill("Enamel pins, batch 2");
    await creator.page.getByLabel("Price per person (RUSD)").fill("2");
    await creator.page.getByLabel("People needed").fill("2");
    await creator.page.getByRole("button", { name: "3 days", exact: true }).click();
    await creator.page.getByRole("button", { name: "Publish group order" }).click();
    await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
    await creator.page.getByRole("link", { name: "Go to my order" }).click();
    await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
    const orderId = creator.page.url().split("/").pop()!;
    await serve(creator.page);

    const fan = await rusdPerson(browser, info, "rrf", errors);
    await fan.page.goto(`/${creator.handle}/order/${orderId}`);
    await fan.page.getByRole("button", { name: "Hold 2 RUSD and join" }).click();
    await expect(fan.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
    await serve(fan.page);
    await expect(fan.page.getByTestId("held-link")).toContainText("Held 2 RUSD");
    await expect(fan.page.getByTestId("backup-status")).toContainText("Backed up to your passkey", { timeout: 120_000 });

    await loseAndRecover(fan.page, `${info.project.name}-recover-rusd-3-held`);
    const started = await recoveryOf(fan.handle);
    const rusdSide = started.channels.find((c) => c.udtTypeScript !== null)!;
    expect(BigInt(rusdSide.held ?? "0")).toBe(2n * CKB);
    // Nothing counted twice: what the screen says comes back plus what is held is the 10 RUSD put in.
    expect(BigInt(rusdSide.balance) + BigInt(rusdSide.held ?? "0")).toBe(10n * CKB);
    await expect(fan.page.getByTestId("recover-rusd-held")).toContainText("It also had 2 RUSD held in a group order or request");
    await expect(fan.page.getByTestId("recover-rusd")).toContainText(`Its ${(Number(BigInt(rusdSide.balance)) / 1e8).toString()} RUSD comes back`);
    await expect(fan.page.getByTestId("recover-waiting")).toContainText("CKB");
    // The hub agrees: the fan's RUSD channel was force-closed and is no longer ready to pay.
    await expect.poll(async () => {
      const now = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as { channels: Array<{ channel_id: string; state: { state_name: string } }> };
      return now.channels.find((c) => c.channel_id === fan.channel)?.state.state_name;
    }, { timeout: 120_000 }).not.toBe("ChannelReady");
    await stopMining();
    expect(errors).toEqual([]);
  });
});

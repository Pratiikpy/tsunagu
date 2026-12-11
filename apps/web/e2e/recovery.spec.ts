import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { tokenCipher } from "@tsunagu/payments";
import { addTipJar, env, hubChannel, onTestnet, person, rpc, startMining } from "./helpers";

/**
 * Lost phone (ADR-14), on the dev chain. A creator's pocket holds money; then "the phone is lost":
 * this browser's pocket storage is wiped and only the passkey remains (as on a new phone with a
 * synced passkey). Opening the pocket offers recovery; the backup closes the old pocket and its
 * money arrives at the creator's own wallet. Then a new pocket opens on this device.
 *
 * Runs on the dev chain (epochs mined) and on testnet (the real ~4 h safety wait).
 *
 * Limit: Chrome's virtual authenticator can't export a passkey's PRF secret, so the "new phone" is
 * this same browser with its pocket storage removed. Cross-device PRF stays NOT VERIFIED (ADR-14).
 */
const POCKET_DBS = ["tsunagu-pocket", "tsunagu-pocket-meta"];

/** Copy whole IndexedDB databases inside the page (src → dst, replacing dst), stores and records alike. */
async function copyDatabases(page: Page, pairs: Array<[string, string]>): Promise<void> {
  await page.evaluate(async (pairs) => {
    const open = (name: string, version?: number, upgrade?: (db: IDBDatabase) => void) => new Promise<IDBDatabase>((res, rej) => {
      const r = version ? indexedDB.open(name, version) : indexedDB.open(name);
      if (upgrade) r.onupgradeneeded = () => upgrade(r.result);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const drop = (name: string) => new Promise<void>((res) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => res(); });
    for (const [src, dst] of pairs) {
      const from = await open(src);
      const stores = [...from.objectStoreNames].map((n) => { const st = from.transaction(n).objectStore(n); return { n, keyPath: st.keyPath as string | null, auto: st.autoIncrement }; });
      const data: Record<string, { keys: IDBValidKey[]; values: unknown[] }> = {};
      for (const { n } of stores) {
        data[n] = await new Promise((res) => {
          const st = from.transaction(n).objectStore(n);
          const k = st.getAllKeys(); const v = st.getAll();
          v.onsuccess = () => res({ keys: k.result, values: v.result });
        });
      }
      const version = from.version; from.close();
      await drop(dst);
      const to = await open(dst, version, (db) => { for (const x of stores) db.createObjectStore(x.n, { keyPath: x.keyPath ?? undefined, autoIncrement: x.auto }); });
      for (const x of stores) {
        await new Promise<void>((res, rej) => {
          const tx = to.transaction(x.n, "readwrite"); const st = tx.objectStore(x.n);
          data[x.n]!.values.forEach((v, i) => (x.keyPath ? st.put(v) : st.put(v, data[x.n]!.keys[i])));
          tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
        });
      }
      to.close();
    }
  }, pairs);
}

test("a lost phone's pocket money comes back to the owner's wallet from a new device", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  // Testnet waits out the real safety wait (one epoch, about 4 hours); the dev chain mines it.
  test.setTimeout(onTestnet ? 7 * 3_600_000 : 1_200_000);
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
  await expect(creator.page.getByTestId("balance")).toContainText(/\d+\.95 CKB/, { timeout: 120_000 });
  // The pocket says it is backed up (a kit is saved before every signature).
  await creator.page.reload();
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("backup-status")).toContainText("Backed up to your passkey", { timeout: 120_000 });
  // The hub's view: its remote side is the pocket's own balance.
  const pocketBalance = BigInt((await hubChannel(channel))!.remote_balance);

  // The lost phone's hub sign-in, as the server holds it: it works now.
  const pocketToken = async () => {
    const db = new pg.Client({ connectionString: env.DATABASE_URL });
    await db.connect();
    try {
      const row = (await db.query("select p.token_ciphertext as t, p.root_signer_pubkey as root from pockets p join users u on u.id = p.user_id where u.handle = $1 and p.role = 'main' and p.status <> 'closed' order by p.created_at desc limit 1", [creator.handle])).rows[0] as { t: string; root: string };
      return { token: tokenCipher(env.TOKEN_KEY!).decrypt(row.t), root: row.root };
    } finally { await db.end(); }
  };
  const lost = await pocketToken();
  await rpc(env.HUB_RPC_URL!, "list_channels", [{}], lost.token);

  // The phone is lost: this device keeps the passkey but no pocket. Its storage is kept aside, so
  // "the old phone" can come back at the end.
  await creator.page.goto("/home");
  await copyDatabases(creator.page, POCKET_DBS.map((n) => [n, `lost-phone-${n}`]));
  await creator.page.evaluate(async () => {
    for (const name of ["tsunagu-pocket", "tsunagu-pocket-meta"]) {
      await new Promise<void>((resolve) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => resolve(); });
    }
  });

  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("recover-pocket")).toContainText("Your pocket is on another phone", { timeout: 60_000 });
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-recover-1-elsewhere.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "I lost that phone" }).click();
  await expect(creator.page.getByTestId("recover-pocket")).toContainText("Your old pocket will be closed for good");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-recover-2-confirm.png`, fullPage: true });
  // Starting a recovery without the passkey check is refused before anything happens (ADR-212).
  const bare = await creator.page.request.post("/api/pocket/recover", { headers: { "x-pocket-role": "main" }, data: {
    registration: { root_signer_pubkey: lost.root }, channelId: channel,
    destination: { code_hash: `0x${"11".repeat(32)}`, hash_type: "type", args: "0x" },
  } });
  expect(bare.status()).toBe(403);
  await creator.page.getByRole("button", { name: "Close it and bring my money back" }).click();
  await expect(creator.page.getByTestId("recover-waiting")).toBeVisible({ timeout: 120_000 });
  // The lost phone's token was revoked; the recovering page's new one works (ADR-212).
  await expect(rpc(env.HUB_RPC_URL!, "list_channels", [{}], lost.token)).rejects.toThrow(/nauthori|epoch|revoked|token/i);
  await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], (await pocketToken()).token);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-recover-3-waiting.png`, fullPage: true });

  // The safety wait: mine epochs on the dev chain until the watchtower asks and the kit signs.
  const ckb = env.CKB_RPC_URL!;
  const epochs = (async () => {
    if (onTestnet) return;
    for (let i = 0; i < 120; i++) {
      if (await creator.page.getByTestId("recover-done").isVisible().catch(() => false)) return;
      await rpc(ckb, "generate_epochs", ["0x1"]).catch(() => undefined);
      await new Promise((r) => setTimeout(r, 3000));
    }
  })();
  await expect(creator.page.getByTestId("recover-done")).toBeVisible({ timeout: onTestnet ? 6.5 * 3_600_000 : 900_000 });
  await epochs;
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-recover-4-done.png`, fullPage: true });

  // Source of truth: the chain. The recovery record holds where the money went and what that
  // address held before; it now holds the pocket's balance more (less the small settlement fee).
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const rec = (await db.query("select p.recovery, p.status from pockets p join users u on u.id = p.user_id where u.handle = $1 and p.recovery is not null", [creator.handle])).rows[0] as { recovery: { baseline: string; balance: string; destination: unknown }; status: string };
  await db.end();
  expect(rec.status).toBe("closed");
  expect(BigInt(rec.recovery.balance)).toBe(pocketBalance);
  const now = BigInt(((await rpc(ckb, "get_cells_capacity", [{ script: rec.recovery.destination, script_type: "lock" }])) as { capacity: string }).capacity);
  expect(now - BigInt(rec.recovery.baseline)).toBeGreaterThanOrEqual(pocketBalance - 1_000_000n);
  const closed = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as { channels: Array<{ channel_id: string; shutdown_transaction_hash?: string; state: { state_name: string } }> };
  const shut = closed.channels.find((c) => c.channel_id === channel);
  expect(shut?.state.state_name).toBe("Closed");
  // Done means Fiber's settlement is over on chain (ADR-35): no cell under the channel's commitment
  // lock is left, and what the settlement paid the owner (recorded) is the balance and the reserve.
  const commitment = (await rpc(ckb, "get_transaction", [shut!.shutdown_transaction_hash])) as { transaction: { outputs: Array<{ lock: { code_hash: string; hash_type: string; args: string } }> } };
  const commitmentLock = commitment.transaction.outputs[0]!.lock;
  const left = (await rpc(ckb, "get_cells", [{ script: { ...commitmentLock, args: commitmentLock.args.slice(0, 74) }, script_type: "lock", script_search_mode: "prefix" }, "asc", "0x10"])) as { objects: unknown[] };
  expect(left.objects).toEqual([]);
  const recorded = BigInt((rec.recovery as { arrived?: string }).arrived ?? "0");
  expect(recorded).toBeGreaterThan(pocketBalance);

  // A new pocket opens on this device.
  await creator.page.getByRole("button", { name: "Set up a new pocket here" }).click();
  if (onTestnet) {
    // Off the dev chain a new pocket is filled from a wallet: the QA test wallet, one approval.
    await creator.page.getByRole("button", { name: "500 CKB", exact: true }).click();
    await creator.page.getByRole("button", { name: "Use a QA test wallet (testnet)" }).click();
    await expect(creator.page.getByTestId("wallet-connected")).toBeVisible({ timeout: 120_000 });
    await creator.page.getByRole("button", { name: "Set up a new pocket", exact: true }).click();
    await creator.page.getByRole("button", { name: "Approve in the test wallet" }).click({ timeout: 600_000 });
  }
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: onTestnet ? 900_000 : 240_000 });
  expect(await creator.page.getByTestId("balance").getAttribute("data-channel-id")).not.toBe(channel);

  // The old phone comes back online with its old pocket (QA area A, finding 5: it said "Something
  // went wrong" with a 404). It says plainly that the pocket was closed from another device.
  await creator.page.goto("/home");
  await copyDatabases(creator.page, POCKET_DBS.map((n) => [`lost-phone-${n}`, n]));
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("pocket-replaced")).toBeVisible({ timeout: 60_000 });
  await expect(creator.page.getByTestId("pocket-replaced")).toContainText("Its money went back to your wallet");
  await expect(creator.page.getByTestId("pocket-replaced")).toContainText("Your pocket now lives on that other device");
  await expect(creator.page.locator(".alert")).toHaveCount(0);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-recover-5-old-phone-back.png`, fullPage: true });
  await stopMining();
  expect(errors).toEqual([]);
});

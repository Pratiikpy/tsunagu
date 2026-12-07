import { expect, test, type Page } from "@playwright/test";
import { appendFileSync } from "node:fs";
import pg from "pg";
import { env, onTestnet, person, rpc, startMining } from "./helpers";

/**
 * Lost phone with money in a hold (ADR-14, long run: about a day and a half of wall-clock time).
 * A fan holds 12 CKB in a group order that won't fill, then loses the phone. Recovery returns the
 * pocket's free balance after the safety wait, and the held 12 CKB after the hold expires (hold
 * expiries are wall-clock, so no shortcut exists). Progress goes to e2e-shots/recovery-holds.jsonl.
 */
const LOG = "e2e-shots/recovery-holds.jsonl";
const note = (event: string, detail: Record<string, unknown> = {}) =>
  appendFileSync(LOG, `${JSON.stringify({ at: new Date().toISOString(), event, ...detail }, (_k, v) => (typeof v === "bigint" ? v.toString() : v))}\n`);

async function startOrder(page: Page): Promise<string> {
  await page.goto("/home/orders/new");
  await page.getByLabel("What are you ordering?").fill("Washi tape bundle");
  await page.getByLabel("Price per person (CKB)").fill("12");
  await page.getByLabel("People needed").fill("4");
  await page.getByRole("button", { name: "3 days", exact: true }).click();
  await page.getByRole("button", { name: "Publish group order" }).click();
  await expect(page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  await page.getByRole("link", { name: "Go to my order" }).click();
  await expect(page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop() as string;
}

test("a lost phone's held money comes back after its hold expires", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain long run; testnet hold expiries are covered by T-4/T-5");
  test.skip(!process.env.RUN_LONG, "Long run (about 36 h): set RUN_LONG=1");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(3 * 24 * 3_600_000);
  const errors: string[] = [];
  const stopBlocks = startMining();
  const creator = await person(await browser.newContext(info.project.use), "hc", errors);
  const id = await startOrder(creator.page);
  // The shortest deadline the rules allow (an hour), so the hold expires a day after it.
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  db.on("error", (e) => note("db-connection-lost", { error: String(e) }));
  await db.connect();
  await db.query("update campaigns set deadline_at = now() + interval '61 minutes' where id = $1", [id]);
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });

  const fanCtx = await browser.newContext(info.project.use);
  const fan = await person(fanCtx, "hf", errors);
  await fan.page.goto(`/${creator.handle}/order/${id}`);
  await fan.page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
  await expect(fan.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
  note("held", { handle: fan.handle, order: id });

  // The fan's phone is lost.
  await fan.page.goto("/home");
  await fan.page.evaluate(async () => {
    for (const name of ["tsunagu-pocket", "tsunagu-pocket-meta"]) {
      await new Promise<void>((resolve) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => resolve(); });
    }
  });
  await fan.page.goto("/pocket");
  await fan.page.getByRole("button", { name: "Open my pocket" }).click();
  await fan.page.getByRole("button", { name: "I lost that phone" }).click({ timeout: 60_000 });
  await fan.page.getByRole("button", { name: "Close it and bring my money back" }).click();
  await expect(fan.page.getByTestId("recover-waiting")).toBeVisible({ timeout: 120_000 });
  await expect(fan.page.getByTestId("recover-held")).toContainText("12 CKB");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-recover-held.png`, fullPage: true });
  const rec = (await db.query("select p.recovery from pockets p join users u on u.id = p.user_id where u.handle = $1 and p.recovery is not null", [fan.handle])).rows[0] as { recovery: { baseline: string; balance: string; held: string; heldUntil: number; destination: unknown } };
  note("recovering", { balance: rec.recovery.balance, held: rec.recovery.held, heldUntil: new Date(rec.recovery.heldUntil).toISOString() });
  // Nothing more is read from the database: a connection left idle for a day and a half ended the
  // run when Postgres restarted (7 Dec), so it is closed before the wait.
  await db.end();
  expect(BigInt(rec.recovery.held)).toBeGreaterThan(0n);
  // Read over a day and a half of waiting: one slow answer from the dev node must not end the run.
  const arrived = async (): Promise<bigint> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return BigInt(((await rpc(env.CKB_RPC_URL!, "get_cells_capacity", [{ script: rec.recovery.destination, script_type: "lock" }])) as { capacity: string }).capacity) - BigInt(rec.recovery.baseline);
      } catch (e) {
        if (attempt >= 20) throw e;
        note("chain-read-retry", { attempt, error: String(e) });
        await new Promise((r) => setTimeout(r, 15_000));
      }
    }
  };

  // Mine epochs only until the free balance arrives (the safety wait), then plain blocks.
  for (let i = 0; i < 120 && (await arrived()) + 1_000_000n < BigInt(rec.recovery.balance); i++) {
    await rpc(env.CKB_RPC_URL!, "generate_epochs", ["0x1"]).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 3000));
  }
  note("balance-arrived", { arrived: await arrived() });

  // The held part: after the hold's expiry the watchtower asks, the recovery page signs.
  const want = BigInt(rec.recovery.balance) + BigInt(rec.recovery.held) - 2_000_000n;
  for (let tick = 0; ; tick++) {
    const a = await arrived();
    if (tick % 10 === 0) note("waiting", { arrived: a, want });
    if (a >= want) break;
    if (Date.now() > rec.recovery.heldUntil + 30 * 3_600_000) break;
    await new Promise((r) => setTimeout(r, 60_000));
  }
  const total = await arrived();
  note("end", { arrived: total, want });
  await stopBlocks();
  // The held money came back to the fan's own wallet, not merely time passing.
  expect(total).toBeGreaterThanOrEqual(want);
  await expect(fan.page.getByTestId("recover-done")).toBeVisible({ timeout: 600_000 });
});

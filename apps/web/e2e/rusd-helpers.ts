import { expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import pg from "pg";
import { env, hubChannel, person, rpc } from "./helpers";

export const RUSD = 100_000_000n;

/** Add RUSD from the pocket screen (the dev funder is the wallet) and wait until it can be spent. */
export async function addRusd(page: Page, amount: string): Promise<string> {
  // RUSD is a compact row on the pocket until it holds money; its sheet has the amounts (visual audit P1 #5).
  await page.getByTestId("rusd-row").click();
  await page.getByTestId("rusd-panel").getByRole("button", { name: amount, exact: true }).click();
  await expect(page.getByTestId("rusd-ckb-note")).toContainText("fee reserve");
  await page.getByTestId("add-rusd").click();
  await expect(page.getByTestId("rusd-balance")).toHaveText(amount, { timeout: 300_000 });
  return (await page.getByTestId("rusd-balance").getAttribute("data-channel-id"))!;
}

/** Token base units of the dev XUDT ("RUSD" here) held under `lock`, from the chain's indexer. */
export async function tokensAt(lock: unknown): Promise<bigint> {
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


/** A person with a pocket and `rusd` of RUSD in it: their page, handle, RUSD channel and CKB channel. */
export async function rusdPerson(browser: Browser, info: TestInfo, label: string, errors: string[], rusd = "10 RUSD") {
  const p = await person(await browser.newContext(info.project.use), label, errors);
  const ckb = (await p.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const channel = await addRusd(p.page, rusd);
  return { ...p, channel, ckb };
}

/** The pocket screen open, so the pocket signs (both its channels). */
export async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
  await expect(page.getByTestId("rusd-balance")).toBeVisible({ timeout: 60_000 });
}

/** The hub's record of a channel's balance on the person's side (what they hold). */
export const balanceOf = async (channel: string) => BigInt((await hubChannel(channel))!.remote_balance);

/** A snapshot of both channels of several people, so a test can say what moved and what did not. */
export async function snapshot(people: Array<{ channel: string; ckb: string }>) {
  return Promise.all(people.map(async (p) => ({ rusd: await balanceOf(p.channel), ckb: await balanceOf(p.ckb) })));
}

/** The receipts of payments to `handle` for a purpose: public slug and the asset they were made in. */
export async function receiptsOf(handle: string, purpose: string, byAmount = false): Promise<Array<{ slug: string; asset: string }>> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try {
    const rows = (await db.query(
      "select r.public_slug as slug, p.asset_id as asset from receipts r join payment_requests p on p.id = r.payment_request_id where r.payee_handle = $1 and p.purpose = $2 order by " + (byAmount ? "p.asset_amount, r.created_at" : "r.created_at"),
      [handle, purpose])).rows as Array<{ slug: string; asset: string }>;
    return rows;
  } finally { await db.end(); }
}

/** Open a public receipt as a stranger and check it says RUSD: `received` is what the creator got, `paid` the total. */
export async function expectRusdReceipt(browser: Browser, info: TestInfo, handle: string, purpose: string, index: number, received: string, paid: string, shot: string, byAmount = false) {
  await expect.poll(async () => (await receiptsOf(handle, purpose)).length, { timeout: 60_000 }).toBeGreaterThan(index);
  const r = (await receiptsOf(handle, purpose, byAmount))[index]!;
  expect(r.asset).toBe("rusd");
  const page = await (await browser.newContext(info.project.use)).newPage();
  await page.goto(`/r/${r.slug}`);
  await expect(page.getByTestId("receipt-amount")).toHaveText(received);
  await expect(page.locator(".ticket-row").filter({ hasText: /^Paid(?! request)/ }).first()).toContainText(paid);
  await expect(page.locator(".ticket-body")).not.toContainText("CKB");
  await page.screenshot({ path: `e2e-shots/${info.project.name}-${shot}.png`, fullPage: true });
  await page.context().close();
}

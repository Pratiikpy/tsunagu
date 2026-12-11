import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, signUp } from "./helpers";

async function newTab(page: Page, title: string): Promise<{ id: string; invite: string }> {
  await page.goto("/settle");
  await page.getByLabel("New tab").fill(title);
  await page.getByRole("button", { name: "Start a tab" }).click();
  await expect(page).toHaveURL(/\/settle\/[0-9a-f-]{36}$/);
  return { id: new URL(page.url()).pathname.replace("/settle/", ""), invite: new URL((await page.getByTestId("pay-link").textContent())!).pathname };
}

/**
 * Exact shares in settle-up (ADR-225): three friends, one hotel bill split by nights. Shares that
 * don't add up keep the button off and say by how much; the API refuses them too; the saved shares
 * drive everyone's balance exactly, and the simplified plan follows. No chain needed.
 */
test("a tab expense split by exact amounts balances exactly, and shares that don't add up are refused", async ({ browser }, info) => {
  const errors: string[] = [];
  const a = await signUp(await browser.newContext(info.project.use), "xa", errors);
  const b = await signUp(await browser.newContext(info.project.use), "xb", errors);
  const c = await signUp(await browser.newContext(info.project.use), "xc", errors);
  const tab = await newTab(a.page, "Kyoto trip");
  for (const p of [b.page, c.page]) {
    await p.goto(tab.invite);
    await p.getByRole("button", { name: "Join Kyoto trip" }).click();
    await expect(p).toHaveURL(/\/settle\/[0-9a-f-]{36}$/);
  }

  await a.page.reload();
  await a.page.getByLabel("What for").fill("Hotel, by nights");
  await a.page.getByLabel("Amount (CKB)").fill("100");
  await a.page.getByTestId("share-exact").click();
  const inputs = a.page.getByTestId("share-amount");
  await expect(inputs).toHaveCount(3);
  await inputs.nth(0).fill("20");
  await inputs.nth(1).fill("50");
  await inputs.nth(2).fill("20");
  await expect(a.page.getByTestId("share-left")).toHaveText("10 CKB still to share out");
  await expect(a.page.getByRole("button", { name: "Add expense" })).toBeDisabled();
  await inputs.nth(2).fill("30");
  await expect(a.page.getByTestId("share-left")).toHaveText("The shares add up to the amount.");
  await a.page.screenshot({ path: `e2e-shots/${info.project.name}-x12-settle-exact.png`, fullPage: true });
  await a.page.getByRole("button", { name: "Add expense" }).click();
  await expect(a.page.getByTestId("expense").filter({ hasText: "Hotel, by nights" })).toContainText("exact shares");
  await expect(a.page.getByTestId("expense-shares")).toContainText("50");

  // Everyone's balance follows the shares exactly: a paid 100 and shares 20, so is owed 80.
  await expect(a.page.getByTestId("my-balance")).toHaveAttribute("data-balance", String(80n * 100_000_000n));
  await b.page.reload();
  await expect(b.page.getByTestId("my-balance")).toHaveAttribute("data-balance", String(-50n * 100_000_000n));
  await c.page.reload();
  await expect(c.page.getByTestId("my-balance")).toHaveAttribute("data-balance", String(-30n * 100_000_000n));

  // Source of truth, and the API refusing shares that don't add up.
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const row = (await db.query("select amount, shared_by, shares from ledger_entries where ledger_id = $1", [tab.id])).rows[0] as { amount: string; shared_by: string[]; shares: string[] };
  await db.end();
  expect(row.amount).toBe("10000000000");
  expect(row.shares).toEqual(["2000000000", "5000000000", "3000000000"]);
  const bad = await a.page.request.post(`/api/ledgers/${tab.id}/entries`, { data: { description: "x", amount: "10", paidBy: row.shared_by[0], sharedBy: row.shared_by, shares: ["5", "5", "5"] } });
  expect(bad.status()).toBe(400);
  expect((await bad.json() as { error: string }).error).toContain("more than the amount");
  const neg = await a.page.request.post(`/api/ledgers/${tab.id}/entries`, { data: { description: "x", amount: "10", paidBy: row.shared_by[0], sharedBy: row.shared_by, shares: ["-5", "10", "5"] } });
  expect(neg.status()).toBe(400);

  expect(errors).toEqual([]);
});

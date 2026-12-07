import { appendFileSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { signUp } from "./helpers";

/**
 * T-4 and T-5 on the public testnet (TEST-PLAN §2), with real lock timeouts, so it runs for days:
 *   T-4: a fan holds for a question, and the creator never comes back (her browser is gone).
 *   T-5: a fan holds, goes offline, and the creator answers and settles while the fan is away.
 * Every 10 minutes the hub's view of each channel and held payment is appended to the results
 * file; once every lock has expired, each fan opens their pocket again and the outcome is recorded.
 * Run detached against the testnet app (QA-HANDOFF §21):
 *   TSUNAGU_T45=1 TSUNAGU_TESTNET=1 TSUNAGU_BASE_URL=http://localhost:3100 npx playwright test e2e/hold-timeouts.spec.ts --project=phone
 */
const HUB = process.env.HUB_RPC_URL ?? "";
const TOKEN = process.env.LSP_OPERATOR_TOKEN ?? "";
const OUT = process.env.T45_RESULTS ?? "t45-results.jsonl";
const DAY = 86_400_000;
const POLL_MS = 10 * 60_000;

type Tlc = { id: string; amount: string; payment_hash: string; expiry: string; status: unknown };
type Channel = { channel_id: string; state: { state_name: string }; local_balance: string; remote_balance: string; pending_tlcs?: Tlc[] };
async function channels(): Promise<Channel[]> {
  const r = await fetch(HUB, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "list_channels", params: [{ include_closed: true }] }) });
  return ((await r.json()) as { result: { channels: Channel[] } }).result.channels;
}
const record = (entry: object) => appendFileSync(OUT, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);

async function fill(page: Page): Promise<string> {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "200 CKB", exact: true }).click();
  await page.getByRole("button", { name: "Use a QA test wallet (testnet)" }).click();
  await expect(page.getByTestId("wallet-connected")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await page.getByRole("button", { name: "Approve in the test wallet" }).click({ timeout: 300_000 });
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 900_000 });
  return (await page.getByTestId("balance").getAttribute("data-channel-id"))!;
}

async function reopen(page: Page): Promise<string> {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 600_000 });
  await page.waitForTimeout(120_000); // let it sign whatever the hub has waiting
  return (await page.getByTestId("balance").textContent()) ?? "";
}

test("T-4 and T-5: held money when the creator never returns, and when the fan is offline at settlement", async ({ browser }, info) => {
  test.skip(process.env.TSUNAGU_T45 !== "1" || info.project.name !== "phone", "long-running testnet experiment: TSUNAGU_T45=1");
  test.setTimeout(6 * DAY);
  writeFileSync(OUT, "");
  const errors: string[] = [];

  const creatorCtx = await browser.newContext(info.project.use);
  const creator = await signUp(creatorCtx, "tz", errors);
  const creatorChannel = await fill(creator.page);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /Reply or refund/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  await creator.page.getByLabel("Price per question (CKB)").fill("10");
  await creator.page.getByRole("group", { name: "Days to answer" }).getByRole("button", { name: "1 day", exact: true }).click();
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-ask-block")).toContainText("Live");
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 300_000 });

  async function ask(label: string, question: string) {
    const fan = await signUp(await browser.newContext(info.project.use), label, errors);
    const channel = await fill(fan.page);
    await fan.page.goto(`/${creator.handle}`);
    await fan.page.getByTestId("ask-block").click();
    await fan.page.getByLabel("Your question").fill(question);
    await fan.page.getByRole("button", { name: "Hold 10 CKB and ask" }).click();
    await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "held", { timeout: 600_000 });
    const askPath = new URL(fan.page.url()).pathname;
    await fan.page.goto("about:blank"); // the fan closes the tab: their pocket is offline from here
    return { ...fan, channel, askPath };
  }
  const t4 = await ask("tq", "T-4: will you answer?");
  const t5 = await ask("tr", "T-5: answer while I'm away?");

  // T-5: the creator answers and settles while that fan is offline.
  await creator.page.goto(t5.askPath);
  await creator.page.getByLabel("Your answer").fill("Answered while you were away.");
  await creator.page.getByRole("button", { name: "Send answer and get paid 9.9 CKB" }).click();
  await expect(creator.page.getByTestId("ask-paid")).toBeVisible({ timeout: 600_000 });

  // T-4: the creator's browser profile is gone for good.
  await creatorCtx.close();

  const ids = { creatorChannel, t4Channel: t4.channel, t5Channel: t5.channel };
  record({ event: "setup", ...ids, t4Ask: t4.askPath, t5Ask: t5.askPath });
  const snapshot = async () => {
    const all = await channels();
    const pick = (id: string) => all.find((c) => c.channel_id === id);
    return Object.fromEntries(Object.entries(ids).map(([k, id]) => {
      const c = pick(id);
      return [k, c && { state: c.state.state_name, local: c.local_balance, remote: c.remote_balance, tlcs: (c.pending_tlcs ?? []).map((t) => ({ amount: t.amount, expiry: t.expiry, status: t.status })) }];
    }));
  };
  const first = await snapshot();
  record({ event: "snapshot", ...first });
  // Wait until no held payment remains on the fans' channels, or a lock has had a day past expiry.
  const latestExpiry = Math.max(0, ...Object.values(first).flatMap((c) => (c?.tlcs ?? []).map((t) => Number(BigInt(t.expiry)))));
  const until = Math.max(latestExpiry, Date.now()) + DAY;
  record({ event: "waiting", latestExpiry: latestExpiry ? new Date(latestExpiry).toISOString() : null, until: new Date(until).toISOString() });
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const s = await snapshot().catch((e) => ({ error: String(e) }));
    record({ event: "snapshot", ...s });
    const open = Object.values(s).some((c) => c && typeof c === "object" && "tlcs" in c && (c as { tlcs: unknown[] }).tlcs.length > 0);
    if (!open && Date.now() > latestExpiry) break;
  }

  // Each fan comes back and opens their pocket: what do they have?
  record({ event: "t4-fan-returns", balance: await reopen(t4.page) });
  record({ event: "t5-fan-returns", balance: await reopen(t5.page) });
  record({ event: "final", ...(await snapshot()), errors });
});

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import pg from "pg";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { env, hubChannel, onTestnet, signUp, startMining } from "./helpers";

/**
 * PLAN 10.2, the guided start for someone with no crypto: make a wallet, get CKB, open the pocket,
 * on the dev chain (the dev funder stands in for the wallet and its money). Each step is checked
 * against the database's record (onboarding, onboarding_events) and the pocket against the hub.
 * Screens are captured at 390×844 and 1440×900.
 */

const PHONE = { width: 390, height: 844 };
const DESK = { width: 1440, height: 900 };
const viewportFor = (info: TestInfo) => (info.project.name === "phone" ? PHONE : DESK);

async function withDb<T>(run: (db: pg.Client) => Promise<T>): Promise<T> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try { return await run(db); } finally { await db.end(); }
}

async function events(handle: string): Promise<string[]> {
  return withDb(async (db) => (await db.query<{ e: string }>(
    "select e.step || ':' || e.outcome e from onboarding_events e join users u on u.id = e.user_id where u.handle = $1 order by e.created_at, e.step", [handle])).rows.map((r) => r.e));
}

async function context(browser: Browser, info: TestInfo): Promise<BrowserContext> {
  return browser.newContext({ ...info.project.use, viewport: viewportFor(info) });
}

async function shot(page: Page, info: TestInfo, name: string): Promise<void> {
  await page.screenshot({ path: `e2e-shots/${info.project.name}-gs-${name}.png`, fullPage: true });
}

/** Step 3: open the pocket with the dev funder, mining while it confirms, and land on the done card. */
async function openPocket(page: Page): Promise<void> {
  const stop = startMining();
  try {
    await page.getByRole("button", { name: "Open my pocket" }).click();
    await expect(page.getByTestId("guide-done")).toBeVisible({ timeout: 240_000 });
  } finally {
    await stop();
  }
}

/** The person has an active pocket row (the guide's "done" itself comes from the server's hub read of a ready channel). */
async function hasPocketRow(handle: string): Promise<void> {
  const pocket = await withDb(async (db) => (await db.query<{ id: string }>(
    "select p.id from pockets p join users u on u.id = p.user_id where u.handle = $1 and p.status = 'active' and p.role = 'main'", [handle])).rows[0]);
  expect(pocket, "a pocket row exists").toBeTruthy();
}

test.describe("get started (PLAN 10.2)", () => {
  test.skip(onTestnet, "the dev-chain path: the testnet path needs JoyID or a QA wallet and the live faucet");

  test("a new person goes from no wallet to an open pocket in three steps", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", "one funded pocket per run; desktop opens one in the resume test");
    test.setTimeout(360_000);
    const errors: string[] = [];
    const { page, handle } = await signUp(await context(browser, info), "gs", errors);

    // Home leads to the guide.
    await page.getByRole("link", { name: /Set up your pocket/ }).click();
    await expect(page).toHaveURL(/\/start\/pocket$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Make your wallet");
    await expect(page.getByTestId("guide-step")).toHaveText("Step 1 of 3");
    await expect(page.getByTestId("guide-wallet")).toHaveAttribute("data-state", "current");
    await expect(page.getByTestId("guide-money")).toHaveAttribute("data-state", "todo");
    await shot(page, info, "1-wallet");
    expect(await events(handle)).toEqual(expect.arrayContaining(["started:reached", "wallet:reached"]));

    // Step 1: the test wallet. Step 2 is then checked live against the dev funder's balance.
    await page.getByRole("button", { name: "Use the test wallet" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Open your pocket");
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await expect(page.getByTestId("guide-step")).toHaveText("Step 3 of 3");
    await expect(page.getByTestId("guide-wallet")).toContainText("Test wallet ready");
    await expect(page.getByTestId("guide-money")).toHaveAttribute("data-state", "done");
    await expect(page.getByTestId("guide-money")).toContainText("Test money ready");
    await shot(page, info, "3-pocket");
    const saved = await withDb(async (db) => (await db.query("select o.network, o.wallet_kind from onboarding o join users u on u.id = o.user_id where u.handle = $1", [handle])).rows[0]);
    expect(saved).toEqual({ network: "dev", wallet_kind: "dev-funder" });

    // Step 3: the pocket opens; the hub says the channel is ready (the guide only says done when it is).
    await openPocket(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your pocket is open");
    await expect(page.getByTestId("guide-step")).toHaveText("All set");
    await hasPocketRow(handle);
    await shot(page, info, "4-done");
    expect(await events(handle)).toEqual(expect.arrayContaining(["started:reached", "wallet:reached", "wallet:done", "money:done", "pocket:reached", "pocket:done"]));

    // The pocket screen agrees: 400 CKB to spend (500 funded, 100 set aside).
    await page.getByRole("link", { name: "Go to my pocket" }).click();
    await page.getByRole("button", { name: "Open my pocket" }).click();
    const balance = page.getByTestId("balance");
    await expect(balance).toContainText("400 CKB", { timeout: 120_000 });
    // Source of truth: the hub's own record of the channel. Its remote side is the pocket: 400 CKB to spend.
    const channel = await hubChannel((await balance.getAttribute("data-channel-id")) as string);
    expect(BigInt(channel!.remote_balance)).toBe(400n * 100_000_000n);
    // Home marks the step done.
    await page.goto("/home");
    await expect(page.getByRole("link", { name: /Set up your pocket/ })).toContainText("Done");
    expect(errors).toEqual([]);
  });

  test("leaving part-way and coming back carries on from the same step", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "the phone opens its pocket in the first test");
    test.setTimeout(360_000);
    const errors: string[] = [];
    const ctx = await context(browser, info);
    const first = await signUp(ctx, "gr", errors);
    await first.page.goto("/start/pocket");
    await shot(first.page, info, "1-wallet");
    await first.page.getByRole("button", { name: "Use the test wallet" }).click();
    await expect(first.page.getByTestId("guide-step")).toHaveText("Step 3 of 3");
    await shot(first.page, info, "3-pocket");
    // She leaves the site (the passkey stays with this browser tab, as on a phone).
    const page = first.page;
    await page.goto("about:blank");

    // Later: Home says where she stopped, and the guide opens there.
    await page.goto("/home");
    const step = page.getByRole("link", { name: /Set up your pocket/ });
    await expect(step).toContainText("Carry on: step 3 of 3, open your pocket");
    await step.click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Open your pocket");
    await expect(page.getByTestId("guide-wallet")).toHaveAttribute("data-state", "done");
    await expect(page.getByTestId("guide-money")).toHaveAttribute("data-state", "done");
    await expect(page.getByTestId("guide-pocket")).toHaveAttribute("data-state", "current");
    // "reached" is kept once, however often she comes back.
    await page.reload();
    expect((await events(first.handle)).filter((e) => e === "started:reached")).toHaveLength(1);

    await openPocket(page);
    await hasPocketRow(first.handle);
    await shot(page, info, "4-done");
    // Coming back once it's done shows done, not step 1.
    await page.goto("/start/pocket");
    await expect(page.getByTestId("guide-done")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("when a step fails, the person is told plainly and can try again", async ({ browser }, info) => {
    test.setTimeout(360_000);
    const errors: string[] = [];
    const ctx = await context(browser, info);
    const { page, handle } = await signUp(ctx, "ge", errors);
    const asked: string[] = [];

    // Step 1: saving the wallet fails (the server answers 502). Nothing is saved; trying again works.
    await page.route("**/api/start", (r) => (r.request().method() === "POST"
      ? r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "Tsunagu couldn't save that just now. Please try again." }) })
      : r.continue()));
    await page.goto(`/start/pocket?next=${encodeURIComponent(`/${handle}`)}`);
    await page.getByRole("button", { name: "Use the test wallet" }).click();
    await expect(page.getByTestId("guide-error")).toHaveText("Tsunagu couldn't save that just now. Please try again.");
    await expect(page.getByTestId("guide-step")).toHaveText("Step 1 of 3");
    asked.push("502");
    await shot(page, info, "e1-wallet-failed");
    expect(await withDb(async (db) => (await db.query("select 1 from onboarding o join users u on u.id = o.user_id where u.handle = $1", [handle])).rowCount)).toBe(0);
    await page.unroute("**/api/start");

    // Step 2 with an empty wallet, and the balance check failing: Lightning is offered first, the
    // failure is said, and the page moves on by itself once the check works again.
    await page.route("**/api/start", async (r) => {
      if (r.request().method() === "POST") {
        const real = await r.fetch();
        const view = (await real.json()) as Record<string, unknown>;
        return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...view, position: "money", balance: "0", balanceChecked: true }) });
      }
      return r.fulfill({ status: 503, contentType: "application/json", body: "{}" });
    });
    await page.getByRole("button", { name: "Use the test wallet" }).click();
    await expect(page.getByTestId("guide-step")).toHaveText("Step 2 of 3");
    await expect(page.getByTestId("guide-balance-amount")).toHaveText("0 CKB");
    await expect(page.getByTestId("guide-lightning-link")).toHaveAttribute("href", `/${handle}/treat?pay=lightning`);
    await expect(page.getByTestId("guide-check-failed")).toBeVisible({ timeout: 15_000 });
    asked.push("503");
    await shot(page, info, "e2-money-check-failed");
    await page.unroute("**/api/start");
    await expect(page.getByTestId("guide-step")).toHaveText("Step 3 of 3", { timeout: 15_000 });
    await expect(page.getByTestId("guide-check-failed")).toHaveCount(0);

    // Step 3: the funder can't be reached when the pocket opens. Nothing was taken; the failure is
    // recorded for the operator; trying again opens it.
    await page.route("**/api/dev/funding", (r) => r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "The development funder refused the transaction" }) }));
    await page.getByRole("button", { name: "Open my pocket" }).click();
    await expect(page.getByTestId("guide-error")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("guide-error")).not.toContainText(/stack|TypeError|undefined/);
    asked.push("502");
    await shot(page, info, "e3-pocket-failed");
    await expect(async () => expect(await events(handle)).toContain("pocket:failed")).toPass({ timeout: 10_000 });
    await page.unroute("**/api/dev/funding");
    await openPocket(page);
    await hasPocketRow(handle);
    // The back link goes where she came from.
    await expect(page.getByRole("link", { name: "Back to where I was" })).toHaveAttribute("href", `/${handle}`);

    // The browser logs each refused request this test made; nothing else may be logged.
    const refused = (s: string) => new RegExp(`^ge: Failed to load resource: the server responded with a status of ${s}`);
    const unexpected = errors.filter((e) => !asked.some((s) => refused(s).test(e)));
    expect(unexpected).toEqual([]);
  });

  test("keyboard and screen readers: the first step is reachable, labelled and passes axe", async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "keyboard on the desktop");
    const errors: string[] = [];
    const { page } = await signUp(await context(browser, info), "gk", errors);
    await page.goto("/start/pocket");
    await expect(page.getByRole("list", { name: "Getting started" })).toBeVisible();
    // No serious or critical accessibility problems (WCAG 2.2 AA rules), as e2e/a11y.spec.ts checks other screens.
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    await expect(page.locator("[aria-current=step]")).toHaveCount(1);
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      if (await page.getByRole("button", { name: "Use the test wallet" }).evaluate((b) => b === document.activeElement)) break;
    }
    await expect(page.getByRole("button", { name: "Use the test wallet" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("guide-step")).toHaveText("Step 3 of 3");
    expect(errors).toEqual([]);
  });

  test("signed out, the guide asks to sign in and comes back", async ({ page }) => {
    const r = await page.goto("/start/pocket");
    expect(r?.status()).toBe(200);
    await expect(page).toHaveURL(/\/signin\?next=%2Fstart%2Fpocket$/);
  });
});

// ---- The operator's drop-off by step (PLAN 10.3), from the guide's records ----

const OPERATOR = process.env.TSUNAGU_OPERATOR_ID;
const seededReal: string[] = [];
test.afterEach(async () => {
  if (seededReal.length === 0) return;
  await withDb((db) => db.query("update users set test_account = 'operator' where id = any($1) and test_account is null", [seededReal.splice(0)]));
});

async function signInOperator(ctx: BrowserContext): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  await withDb(async (db) => {
    await db.query("insert into users (id, handle, display_name, test_account) values ($1, $2, 'Operator', 'suite') on conflict do nothing", [OPERATOR, `op_${(OPERATOR as string).slice(0, 8).replace(/-/g, "")}`]);
    await db.query("insert into sessions (id, user_id, token_hash, expires_at) values ($1, $2, $3, now() + interval '1 hour')", [randomUUID(), OPERATOR, createHash("sha256").update(token).digest("hex")]);
  });
  const base = new URL(test.info().project.use.baseURL ?? "http://localhost:3000");
  await ctx.addCookies([{ name: "tsunagu_session", value: token, domain: base.hostname, path: "/", httpOnly: true, sameSite: "Lax" }]);
}

/** The guide's funnel computed in SQL alone, real accounts only. */
async function guideTruth(db: pg.Client) {
  const q = async (where: string) => (await db.query<{ n: number }>(
    `select count(distinct e.user_id)::int n from onboarding_events e join users u on u.id = e.user_id where u.test_account is null and ${where}`)).rows[0]!.n;
  const signedUp = (await db.query<{ n: number }>("select count(*)::int n from users where test_account is null")).rows[0]!.n;
  return {
    signedUp,
    started: await q("e.step = 'started'"),
    wallet: await q("e.step = 'wallet' and e.outcome = 'done'"),
    money: await q("e.step = 'money' and e.outcome = 'done'"),
    pocket: await q("e.step = 'pocket' and e.outcome = 'done'"),
    moneyProblems: await q("e.step in ('faucet', 'balance', 'money') and e.outcome = 'failed'"),
  };
}

test("the operator page shows the guide's drop-off by step, real accounts only", async ({ browser }, info) => {
  test.skip(onTestnet, "seeds the dev database");
  test.skip(!OPERATOR, "start the server with OPERATOR_USER_IDS and run with TSUNAGU_OPERATOR_ID set to the same id");
  test.skip(info.project.name !== "desktop", "one run is enough");
  test.setTimeout(120_000);
  const errors: string[] = [];

  // Five real people at different steps, one with a faucet problem; a test account who finished is left out.
  await withDb(async (db) => {
    const person = async (test: string | null) => {
      const id = randomUUID();
      await db.query("insert into users (id, handle, display_name, test_account) values ($1, $2, $2, $3)", [id, `gf_${randomBytes(5).toString("hex")}`, test]);
      if (!test) seededReal.push(id);
      return id;
    };
    const ev = (id: string, step: string, outcome: string) => db.query("insert into onboarding_events (id, user_id, step, outcome, network) values ($1, $2, $3, $4, 'testnet')", [randomUUID(), id, step, outcome]);
    const path: Array<Array<[string, string]>> = [
      [["started", "reached"]],
      [["started", "reached"], ["wallet", "done"]],
      [["started", "reached"], ["wallet", "done"], ["faucet", "failed"]],
      [["started", "reached"], ["wallet", "done"], ["money", "done"]],
      [["started", "reached"], ["wallet", "done"], ["money", "done"], ["pocket", "done"]],
    ];
    for (const steps of path) { const id = await person(null); for (const [s, o] of steps) await ev(id, s, o); }
    const tester = await person("suite");
    for (const [s, o] of path[4]!) await ev(tester, s, o);
  });

  const ctx = await context(browser, info);
  await signInOperator(ctx);
  const op = await ctx.newPage();
  op.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  op.on("pageerror", (e) => errors.push(e.message));
  await op.goto("/home/operator");
  const card = op.getByTestId("op-guide");
  const pct = (a: number, b: number) => (b === 0 ? "–" : `${Math.round((a / b) * 100)}%`);
  // Other runs may add accounts meanwhile: read the truth and the page together until they agree.
  let truth = await withDb(guideTruth);
  await expect(async () => {
    await op.reload();
    truth = await withDb(guideTruth);
    const line = (n: number, before: number) => `${n.toLocaleString("en-GB")} · ${pct(n, before)} of the step before`;
    await expect(card.locator("li[data-step=started] strong")).toHaveText(line(truth.started, truth.signedUp), { timeout: 1000 });
    await expect(card.locator("li[data-step=wallet] strong")).toHaveText(line(truth.wallet, truth.started), { timeout: 1000 });
    await expect(card.locator("li[data-step=money] strong")).toHaveText(line(truth.money, truth.wallet), { timeout: 1000 });
    await expect(card.locator("li[data-step=pocket] strong")).toHaveText(line(truth.pocket, truth.money), { timeout: 1000 });
    await expect(op.getByTestId("op-guide-wallet")).toContainText(`${(truth.started - truth.wallet).toLocaleString("en-GB")} stopped here`, { timeout: 1000 });
    await expect(op.getByTestId("op-guide-money")).toContainText(`${(truth.wallet - truth.money).toLocaleString("en-GB")} stopped here · ${truth.moneyProblems.toLocaleString("en-GB")} hit a problem`, { timeout: 1000 });
  }).toPass({ timeout: 60_000 });
  // The seeded people move these numbers by exactly their own steps.
  expect(truth.started).toBeGreaterThanOrEqual(5);
  await op.screenshot({ path: `e2e-shots/${info.project.name}-gs-operator.png`, fullPage: true });
  expect(errors).toEqual([]);
});

import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { formatBalance, type AssetId } from "@tsunagu/core";
import { addTipJar, env, onTestnet, person, signUp, startMining } from "./helpers";

/**
 * PLAN 10.3, proof that people come back. One real treat goes over the hub; the rest of the history
 * is seeded straight into the dev database, and the real treat's time is moved back two months, so
 * months of behaviour fit in one run. Every figure on screen is checked against a computation written
 * here in SQL, independent of @tsunagu/core's code.
 */

const SUPPORT = ["tip", "group_order", "goal", "shop_item", "unlock", "metered", "membership", "ask", "invoice"];
const ZONE = "Asia/Tokyo";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

async function withDb<T>(run: (db: pg.Client) => Promise<T>): Promise<T> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try { return await run(db); } finally { await db.end(); }
}

async function userId(db: pg.Client, handle: string): Promise<string> {
  return (await db.query<{ id: string }>("select id from users where handle = $1", [handle])).rows[0]!.id;
}

/** A user made straight in the database; `test` is their test-account mark (null: a real person). */
async function seedUser(db: pg.Client, label: string, test: string | null): Promise<string> {
  const handle = `${label}_${randomBytes(5).toString("hex")}`;
  return (await db.query<{ id: string }>("insert into users (id, handle, display_name, test_account) values ($1, $2, $2, $3) returning id", [randomUUID(), handle, test])).rows[0]!.id;
}

/** A finished payment, as the payment flows leave one. */
async function seedPayment(db: pg.Client, p: { payer: string | null; payee: string; at: Date; status?: string; purpose?: string; asset?: AssetId; amount?: bigint }): Promise<void> {
  await db.query(
    `insert into payment_requests (id, payee_user_id, payer_user_id, purpose, payment_hash, invoice_address, asset_id, asset_amount, kind, status, held_at, expires_at, platform_fee, idempotency_key, created_at, updated_at)
     values ($1, $2, $3, $4, $5, 'seeded-by-retention-spec', $6, $7, 'instant', $8, $9, $9::timestamptz + interval '1 hour', $10, $11, $9, $9)`,
    [randomUUID(), p.payee, p.payer, p.purpose ?? "tip", `0x${randomBytes(32).toString("hex")}`, p.asset ?? "ckb", (p.amount ?? 495_000_000n).toString(),
      p.status ?? "paid", p.at.toISOString(), ((p.amount ?? 495_000_000n) / 99n).toString(), randomUUID()],
  );
}

interface Expected { people: number; returning: number; cohorts: Map<string, { people: number; again: Map<number, number>; anyLater: number }> }

/** Who came back to `payee`, computed in SQL alone: days and months cut with Postgres's own zone rules. */
async function expectedFor(db: pg.Client, payee: string, zone: string): Promise<Expected> {
  const facts = `select payer_user_id p, (coalesce(held_at, updated_at) at time zone $2) t from payment_requests
    where payee_user_id = $1 and status = 'paid' and purpose = any($3) and payer_user_id is not null and payer_user_id <> payee_user_id`;
  const people = (await db.query<{ n: number; r: number }>(`with f as (${facts}), d as (select p, count(distinct t::date) days from f group by p)
    select count(*)::int n, count(*) filter (where days >= 2)::int r from d`, [payee, zone, SUPPORT])).rows[0]!;
  const cells = (await db.query<{ cohort: string; later: number; n: number }>(`with f as (${facts}),
      m as (select p, date_trunc('month', t) mon from f group by p, date_trunc('month', t)),
      first as (select p, min(mon) c from m group by p)
    select to_char(first.c, 'YYYY-MM') cohort,
      ((extract(year from m.mon) - extract(year from first.c)) * 12 + extract(month from m.mon) - extract(month from first.c))::int later,
      count(distinct m.p)::int n
    from first join m on m.p = first.p group by 1, 2 order by 1, 2`, [payee, zone, SUPPORT])).rows;
  const anyLater = (await db.query<{ cohort: string; n: number }>(`with f as (${facts}),
      m as (select p, date_trunc('month', t) mon from f group by p, date_trunc('month', t)),
      first as (select p, min(mon) c from m group by p)
    select to_char(first.c, 'YYYY-MM') cohort, count(distinct first.p) filter (where exists (select 1 from m where m.p = first.p and m.mon > first.c))::int n
    from first group by 1`, [payee, zone, SUPPORT])).rows;
  const cohorts = new Map<string, { people: number; again: Map<number, number>; anyLater: number }>();
  for (const c of cells) {
    const row = cohorts.get(c.cohort) ?? { people: 0, again: new Map<number, number>(), anyLater: 0 };
    if (c.later === 0) row.people = c.n; else row.again.set(c.later, c.n);
    cohorts.set(c.cohort, row);
  }
  for (const a of anyLater) cohorts.get(a.cohort)!.anyLater = a.n;
  return { people: people.n, returning: people.r, cohorts };
}

/** The first instant of the month `back` months before this one, in `zone` (from Postgres). */
async function monthStart(db: pg.Client, zone: string, back: number): Promise<Date> {
  return (await db.query<{ t: Date }>("select (date_trunc('month', now() at time zone $1) - make_interval(months => $2)) at time zone $1 as t", [zone, back])).rows[0]!.t;
}

async function checkStats(page: Page, expected: Expected): Promise<void> {
  const card = page.getByTestId("stats-coming-back");
  await expect(card.getByTestId("stats-returning").locator("strong")).toHaveText(String(expected.returning));
  await expect(card.getByTestId("stats-returning")).toContainText(`of ${expected.people} people`);
  await expect(card.getByTestId("stats-repeat-rate").locator("strong")).toHaveText(`${Math.round((expected.returning * 100) / expected.people)}%`);
  // Below five supporters the table sits behind "See month by month" (visual audit P2 #24).
  const more = card.getByText("See month by month");
  if (await more.count()) await more.click();
  const rows = card.locator("tbody tr");
  const months = await rows.evaluateAll((trs) => trs.map((tr) => tr.getAttribute("data-month") ?? ""));
  expect(months).toHaveLength(6);
  for (const month of months) {
    const want = expected.cohorts.get(month);
    const cells = (await card.locator(`tbody tr[data-month="${month}"] td`).allInnerTexts()).map((s) => s.trim());
    expect(cells[0], `people first paid in ${month}`).toBe(String(want?.people ?? 0));
    for (let k = 1; k <= 5; k++) {
      const text = cells[k]!;
      if (text === "·") continue; // a month that has not started
      expect(text, `${month} +${k}`).toBe(want ? String(want.again.get(k) ?? 0) : "–");
    }
    expect(cells[6], `${month} paid again later`).toBe(want ? `${want.anyLater} · ${Math.round((want.anyLater * 100) / want.people)}%` : "–");
  }
}

test("Stats show who comes back: returning supporters, repeat rate and monthly cohorts in her zone", async ({ browser }, info) => {
  test.skip(onTestnet, "seeds the dev database");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "rc", errors);
  await addTipJar(creator.page);
  const creatorId = await withDb((db) => userId(db, creator.handle));
  // The suite's header marked the account it made as a test account at sign-up.
  expect(await withDb(async (db) => (await db.query("select test_account from users where id = $1", [creatorId])).rows[0].test_account)).toBe("suite");

  // Nobody has paid yet: the card explains what will appear.
  const stats = await creator.page.context().newPage();
  stats.on("console", (m) => { if (m.type() === "error") errors.push(`stats: ${m.text()}`); });
  await stats.goto("/home/stats");
  await expect(stats.getByTestId("stats-coming-back-empty")).toContainText("anyone who pays you on a second day counts as returning");
  await stats.getByTestId("stats-coming-back").screenshot({ path: `e2e-shots/${info.project.name}-ret-1-empty.png` });

  // One real treat over the hub.
  const fan = await person(await browser.newContext(info.project.use), "rf", errors);
  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "5 CKB", exact: true }).click();
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
  await stop();

  // She lives in Tokyo. The real treat moves two months back; seeded payments fill in the rest.
  await withDb(async (db) => {
    await db.query("update users set notify_prefs = coalesce(notify_prefs, '{}'::jsonb) || jsonb_build_object('timeZone', $2::text) where id = $1", [creatorId, ZONE]);
    const fanId = await userId(db, fan.handle);
    const m0 = await monthStart(db, ZONE, 0);
    const m1 = await monthStart(db, ZONE, 1);
    const m2 = await monthStart(db, ZONE, 2);
    const at = (base: Date, ms: number) => new Date(base.getTime() + ms);
    const moved = await db.query("update payment_requests set held_at = $3, updated_at = $3 where payee_user_id = $1 and payer_user_id = $2 and status = 'paid' returning id", [creatorId, fanId, at(m2, 3 * DAY + 10 * HOUR)]);
    expect(moved.rowCount).toBe(1);
    // The real fan comes back a month later, and again this month in RUSD: one person whatever the asset.
    await seedPayment(db, { payer: fanId, payee: creatorId, at: at(m1, 5 * DAY + 10 * HOUR) });
    await seedPayment(db, { payer: fanId, payee: creatorId, at: at(m0, 1 * DAY + 2 * HOUR), purpose: "shop_item", asset: "rusd", amount: 300_000_000n });
    // Pays three times on one day: one person, not returning.
    const p1 = await seedUser(db, "rp", "suite");
    for (const h of [10, 12, 14]) await seedPayment(db, { payer: p1, payee: creatorId, at: at(m2, 9 * DAY + h * HOUR) });
    // Half an hour either side of Tokyo's midnight: one day in UTC, two in Tokyo, so returning.
    const p2 = await seedUser(db, "rp", "suite");
    await seedPayment(db, { payer: p2, payee: creatorId, at: at(m1, 7 * DAY - HOUR / 2) });
    await seedPayment(db, { payer: p2, payee: creatorId, at: at(m1, 7 * DAY + HOUR / 2) });
    // Either side of the month boundary in Tokyo: last month's cohort, back one month later.
    const p3 = await seedUser(db, "rp", "suite");
    await seedPayment(db, { payer: p3, payee: creatorId, at: at(m0, -HOUR / 2) });
    await seedPayment(db, { payer: p3, payee: creatorId, at: at(m0, HOUR / 2) });
    // A refund last month does not count: this month's cohort, not returning.
    const p4 = await seedUser(db, "rp", "suite");
    await seedPayment(db, { payer: p4, payee: creatorId, at: at(m1, 2 * DAY), status: "refunded", purpose: "group_order" });
    await seedPayment(db, { payer: p4, payee: creatorId, at: at(m0, 2 * DAY), purpose: "group_order" });
    // A split share last month is not support; a treat this month is.
    const p5 = await seedUser(db, "rp", "suite");
    await seedPayment(db, { payer: p5, payee: creatorId, at: at(m1, 3 * DAY), purpose: "split_payout" });
    await seedPayment(db, { payer: p5, payee: creatorId, at: at(m0, 3 * DAY) });
    // Failed and expired payments, a settle-up, and the creator paying herself: none of them count.
    const p6 = await seedUser(db, "rp", "suite");
    await seedPayment(db, { payer: p6, payee: creatorId, at: at(m2, DAY), status: "failed" });
    await seedPayment(db, { payer: p6, payee: creatorId, at: at(m1, DAY), status: "expired" });
    await seedPayment(db, { payer: p6, payee: creatorId, at: at(m0, DAY), purpose: "settle_up" });
    await seedPayment(db, { payer: creatorId, payee: creatorId, at: at(m1, DAY) });
    await seedPayment(db, { payer: creatorId, payee: creatorId, at: at(m0, DAY) });
  });

  const expected = await withDb((db) => expectedFor(db, creatorId, ZONE));
  // Written out by hand as well, so the SQL itself is checked: the fan, p2 and p3 came back; p1, p4 and p5 did not.
  expect({ people: expected.people, returning: expected.returning }).toEqual({ people: 6, returning: 3 });
  await stats.reload();
  await checkStats(stats, expected);
  await stats.getByTestId("stats-coming-back").scrollIntoViewIfNeeded();
  await stats.getByTestId("stats-coming-back").screenshot({ path: `e2e-shots/${info.project.name}-ret-2-card.png` });
  await stats.screenshot({ path: `e2e-shots/${info.project.name}-ret-3-stats.png`, fullPage: true });
  // Nothing on the card spills past the screen's width.
  const overflow = await stats.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // The same history read in UTC: p2's and p3's two payments each fall on one UTC day, and p3's
  // first moves to the month before. The zone decides who is returning, and the screen follows it.
  const utc = await withDb((db) => expectedFor(db, creatorId, "UTC"));
  expect({ people: utc.people, returning: utc.returning }).toEqual({ people: 6, returning: 1 });
  await withDb((db) => db.query("update users set notify_prefs = notify_prefs || jsonb_build_object('timeZone', 'UTC') where id = $1", [creatorId]));
  await stats.reload();
  await checkStats(stats, utc);
  expect(errors).toEqual([]);
});

const OPERATOR = process.env.TSUNAGU_OPERATOR_ID;

/** Accounts seeded as real people; marked as test accounts afterwards, pass or fail, so the dev numbers stay honest. */
const seededReal: string[] = [];
test.afterEach(async () => {
  if (seededReal.length === 0) return;
  await withDb((db) => db.query("update users set test_account = 'operator' where id = any($1) and test_account is null", [seededReal.splice(0)]));
});

/** Sign a context in as the operator: a session row for the account in OPERATOR_USER_IDS. */
async function signInOperator(context: BrowserContext): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  await withDb(async (db) => {
    await db.query("insert into users (id, handle, display_name, test_account) values ($1, 'operator_e2e', 'Operator', 'suite') on conflict (id) do nothing", [OPERATOR]);
    await db.query("insert into sessions (id, user_id, token_hash, expires_at) values ($1, $2, $3, now() + interval '1 hour')", [randomUUID(), OPERATOR, createHash("sha256").update(token).digest("hex")]);
  });
  const base = new URL(test.info().project.use.baseURL ?? "http://localhost:3000");
  await context.addCookies([{ name: "tsunagu_session", value: token, domain: base.hostname, path: "/", httpOnly: true, sameSite: "Lax" }]);
}

/** The operator's figures, computed in SQL alone. */
async function operatorTruth(db: pg.Client) {
  const real = `from payment_requests pr join users a on a.id = pr.payer_user_id join users b on b.id = pr.payee_user_id
    where pr.status = 'paid' and pr.purpose = any($1) and pr.payer_user_id <> pr.payee_user_id and a.test_account is null and b.test_account is null`;
  const all = (await db.query<{ fans: number; creators: number; n: number }>(`select count(distinct pr.payer_user_id)::int fans, count(distinct pr.payee_user_id)::int creators, count(*)::int n ${real}`, [SUPPORT])).rows[0]!;
  const week = `coalesce(pr.held_at, pr.updated_at) >= date_trunc('week', now() at time zone 'UTC') at time zone 'UTC'`;
  const lastWeek = `coalesce(pr.held_at, pr.updated_at) >= (date_trunc('week', now() at time zone 'UTC') - interval '7 days') at time zone 'UTC' and coalesce(pr.held_at, pr.updated_at) < date_trunc('week', now() at time zone 'UTC') at time zone 'UTC'`;
  const thisWeek = (await db.query<{ fans: number; creators: number }>(`select count(distinct pr.payer_user_id)::int fans, count(distinct pr.payee_user_id)::int creators ${real} and ${week}`, [SUPPORT])).rows[0]!;
  const kept = (await db.query<{ kept: number; before: number }>(`with t as (select distinct pr.payer_user_id p ${real} and ${week}), l as (select distinct pr.payer_user_id p ${real} and ${lastWeek})
    select (select count(*) from t join l using (p))::int kept, (select count(*) from l)::int before`, [SUPPORT])).rows[0]!;
  const volume = (await db.query<{ asset: AssetId; total: string }>(`select pr.asset_id asset, sum(pr.asset_amount + pr.platform_fee)::text total ${real} group by 1 order by 1`, [SUPPORT])).rows;
  const tests = (await db.query<{ n: number }>("select count(*)::int n from users where test_account is not null")).rows[0]!.n;
  const signedUp = (await db.query<{ n: number }>("select count(*)::int n from users where test_account is null")).rows[0]!.n;
  return { ...all, thisWeek, kept, volume, tests, signedUp };
}

async function checkOperator(page: Page): Promise<void> {
  await expect(async () => {
    await page.reload();
    const truth = await withDb(operatorTruth);
    await expect(page.getByTestId("op-fans")).toContainText(`${truth.fans.toLocaleString("en-GB")}${truth.thisWeek.fans} this week`, { timeout: 1000 });
    await expect(page.getByTestId("op-creators")).toContainText(`${truth.creators.toLocaleString("en-GB")}${truth.thisWeek.creators} active this week`, { timeout: 1000 });
    await expect(page.getByTestId("op-payments")).toContainText(truth.n.toLocaleString("en-GB"), { timeout: 1000 });
    for (const v of truth.volume) await expect(page.getByTestId("op-volume")).toContainText(formatBalance(BigInt(v.total), v.asset === "rusd" ? "rusd" : "ckb"), { timeout: 1000 });
    await expect(page.getByTestId("op-excluded")).toContainText(`${truth.tests.toLocaleString("en-GB")} test accounts are left out`, { timeout: 1000 });
    await expect(page.getByTestId("op-funnel")).toContainText(`Signed up${truth.signedUp.toLocaleString("en-GB")} · 100%`, { timeout: 1000 });
    const kept = truth.kept.before === 0 ? "–" : `${truth.kept.kept} of ${truth.kept.before} · ${Math.round((truth.kept.kept * 100) / truth.kept.before)}%`;
    await expect(page.locator("[data-testid=op-weeks] tbody tr").last().locator("td").nth(1)).toHaveText(kept, { timeout: 1000 });
  }).toPass({ timeout: 60_000 });
}

test("the operator page: 404 for everyone else, honest numbers with test accounts left out", async ({ browser }, info) => {
  test.skip(onTestnet, "seeds the dev database");
  test.skip(!OPERATOR, "start the server with OPERATOR_USER_IDS and run with TSUNAGU_OPERATOR_ID set to the same id");
  test.setTimeout(300_000);
  const errors: string[] = [];

  // Signed out, and signed in as anyone else: the same 404 as a page that does not exist.
  const stranger = await (await browser.newContext(info.project.use)).newPage();
  const missing = await stranger.goto("/home/no-such-page");
  expect(missing?.status()).toBe(404);
  const out = await stranger.goto("/home/operator");
  expect(out?.status()).toBe(404);
  await expect(stranger.locator("body")).not.toContainText("Real accounts only");
  expect((await stranger.request.post("/api/operator/test-accounts", { data: { handle: "anyone", test: true } })).status()).toBe(404);
  const someone = await signUp(await browser.newContext(info.project.use), "rn", errors);
  expect((await someone.page.goto("/home/operator"))?.status()).toBe(404);
  await expect(someone.page.locator("body")).not.toContainText("Real accounts only");
  expect((await someone.page.request.post("/api/operator/test-accounts", { data: { handle: someone.handle, test: false } })).status()).toBe(404);
  // The refused request changed nothing.
  expect(await withDb(async (db) => (await db.query("select test_account from users where handle = $1", [someone.handle])).rows[0].test_account)).toBe("suite");

  // Real people paying a real creator over three weeks (seeded, times set in the past).
  const seeded = await withDb(async (db) => {
    const creatorR = await seedUser(db, "ro", null);
    const fans = [await seedUser(db, "ro", null), await seedUser(db, "ro", null), await seedUser(db, "ro", null)];
    const week = (await db.query<{ t: Date }>("select date_trunc('week', now() at time zone 'UTC') at time zone 'UTC' t")).rows[0]!.t.getTime();
    const at = (w: number, h: number) => new Date(week + w * 7 * DAY + h * HOUR);
    await seedPayment(db, { payer: fans[0]!, payee: creatorR, at: at(-2, 10) });
    await seedPayment(db, { payer: fans[0]!, payee: creatorR, at: at(-1, 10) });
    await seedPayment(db, { payer: fans[1]!, payee: creatorR, at: at(-1, 11) });
    await seedPayment(db, { payer: fans[0]!, payee: creatorR, at: new Date(Math.min(Date.now() - 60_000, at(0, 1).getTime())) });
    await seedPayment(db, { payer: fans[2]!, payee: creatorR, at: new Date(Date.now() - 60_000), purpose: "membership", asset: "rusd", amount: 500_000_000n });
    // A test fan paying the real creator, and a refund: both left out.
    const tester = await seedUser(db, "ro", "suite");
    await seedPayment(db, { payer: tester, payee: creatorR, at: new Date(Date.now() - 60_000) });
    await seedPayment(db, { payer: fans[1]!, payee: creatorR, at: new Date(Date.now() - 60_000), status: "refunded" });
    const handle = (await db.query<{ handle: string }>("select handle from users where id = $1", [creatorR])).rows[0]!.handle;
    seededReal.push(creatorR, ...fans);
    return { creatorR, fans, handle };
  });

  const opContext = await browser.newContext(info.project.use);
  await signInOperator(opContext);
  const op = await opContext.newPage();
  op.on("console", (m) => { if (m.type() === "error") errors.push(`operator: ${m.text()}`); });
  op.on("pageerror", (e) => errors.push(`operator: ${e.message}`));
  const shown = await op.goto("/home/operator");
  expect(shown?.status()).toBe(200);
  await expect(op.getByTestId("operator")).toBeVisible();
  await checkOperator(op);
  await op.screenshot({ path: `e2e-shots/${info.project.name}-ret-4-operator.png`, fullPage: true });

  // The operator marks the seeded creator as a test account from the page: her payments leave the numbers.
  const before = await withDb(operatorTruth);
  await op.getByLabel("Handle").fill(seeded.handle);
  await op.getByRole("button", { name: "Mark as test" }).click();
  await expect(op.getByTestId("op-mark-done")).toContainText(`${seeded.handle} is now left out as a test account.`);
  const after = await withDb(operatorTruth);
  expect(after.n).toBeLessThanOrEqual(before.n - 4);
  expect(await withDb(async (db) => (await db.query("select test_account from users where id = $1", [seeded.creatorR])).rows[0].test_account)).toBe("operator");
  await checkOperator(op);
  // An unknown handle is refused with a sentence.
  await op.getByLabel("Handle").fill("nobody_has_this_one");
  await op.getByRole("button", { name: "Count as real" }).click();
  await expect(op.getByTestId("op-mark").getByRole("alert")).toContainText("No account has the handle nobody_has_this_one.");

  // The two 404s this test asks for (the refused page, the unknown handle) are logged by the browser; nothing else may be.
  const asked = "Failed to load resource: the server responded with a status of 404 (Not Found)";
  expect(errors.filter((e) => e !== `rn: ${asked}` && e !== `operator: ${asked}`)).toEqual([]);
  expect(errors.length).toBeLessThanOrEqual(2);
});

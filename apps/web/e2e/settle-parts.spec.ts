import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test";
import pg from "pg";
import { env, hubChannel, person, startMining } from "./helpers";

const CKB = 100_000_000n;
/** "379.25" (as the amount field shows it) in shannons. */
const shannons = (text: string) => {
  const [whole, frac = ""] = text.replace(/,/g, "").split(".");
  return BigInt(whole!) * CKB + BigInt((frac + "00000000").slice(0, 8));
};

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

async function newTab(page: Page, title: string): Promise<{ url: string; invite: string; id: string }> {
  await page.goto("/settle");
  await page.getByLabel("New tab").fill(title);
  await page.getByRole("button", { name: "Start a tab" }).click();
  await expect(page).toHaveURL(/\/settle\/[0-9a-f-]{36}$/);
  const url = new URL(page.url()).pathname;
  return { url, id: url.replace("/settle/", ""), invite: new URL((await page.getByTestId("pay-link").textContent())!).pathname };
}

async function join(page: Page, invite: string, title: string) {
  await page.goto(invite);
  await page.getByRole("button", { name: `Join ${title}` }).click();
  await expect(page).toHaveURL(/\/settle\/[0-9a-f-]{36}$/);
}

async function addExpense(page: Page, what: string, amount: string, notSharing: string[] = []) {
  await page.getByLabel("What for").fill(what);
  await page.getByLabel("Amount (CKB)").fill(amount);
  for (const who of notSharing) await page.getByTestId("expense-form").getByRole("checkbox", { name: who }).uncheck();
  await page.getByRole("button", { name: "Add expense" }).click();
  await expect(page.getByTestId("expense").filter({ hasText: what })).toHaveCount(1);
}

/** Paid settlements in the tab, as the page lists them. */
const paidRows = (page: Page) => page.locator("[data-testid='settlement'][data-status='paid']");

/**
 * Settle-up beyond the happy path (QA area E):
 *  1. a debt bigger than the receiver's pocket can take in one payment is paid in parts, each exact;
 *  2. a pocket without enough is told how much is missing before anything is asked for, and nothing
 *     lingers on the tab;
 *  5. whoever added an expense can correct or remove it while nothing has been paid since;
 *  6. a friend who opens the invite signed out signs up and lands back on it.
 */
test("a big debt is paid in parts, short pockets are told what is missing, expenses can be corrected", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const a = await person(await browser.newContext(info.project.use), "pa", errors);
  const aChannel = (await a.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const b = await person(await browser.newContext(info.project.use), "pb", errors);
  const c = await person(await browser.newContext(info.project.use), "pc", errors);
  const db = new pg.Pool({ connectionString: env.DATABASE_URL });

  const hotel = await newTab(a.page, "Hotel week");
  for (const friend of [b, c]) await join(friend.page, hotel.invite, "Hotel week");

  // 5. A typo, corrected and then removed by the person who added it; nobody else can touch it.
  await a.page.reload();
  await addExpense(a.page, "x", "5");
  await b.page.reload();
  await expect(b.page.getByRole("button", { name: "Correct x" })).toHaveCount(0);
  const entryId = (await db.query<{ id: string }>("select id from ledger_entries where ledger_id = $1", [hotel.id])).rows[0]!.id;
  const notMine = await b.page.request.delete(`/api/ledgers/${hotel.id}/entries/${entryId}`);
  expect(notMine.status()).toBe(409);
  expect(((await notMine.json()) as { error: string }).error).toContain("Only the person who added");
  await a.page.getByRole("button", { name: "Correct x" }).click();
  await a.page.getByLabel("What for").fill("Taxi");
  await a.page.getByLabel("Amount (CKB)").fill("6");
  await a.page.screenshot({ path: `e2e-shots/${info.project.name}-57-settle-correct.png`, fullPage: true });
  await a.page.getByRole("button", { name: "Save changes" }).click();
  await expect(a.page.getByTestId("expense")).toHaveText([/Taxi · you paid\s*6 CKB/]);
  await b.page.reload();
  await expect(b.page.getByTestId("my-debt")).toContainText("2 CKB");
  await a.page.getByRole("button", { name: "Remove Taxi" }).click();
  await a.page.getByRole("button", { name: "Yes, remove" }).click();
  await expect(a.page.getByTestId("expense")).toHaveCount(0);
  await b.page.reload();
  await expect(b.page.getByTestId("my-balance")).toContainText("You're even");

  // The real expense: 1,500 CKB shared by three, so b and c each owe a 500.
  await addExpense(a.page, "Hotel", "1500");
  await serve(a.page);

  // 2. c has spent most of their pocket in another tab first (paying b 300 there).
  const train = await newTab(b.page, "Train");
  await join(c.page, train.invite, "Train");
  await b.page.reload();
  await addExpense(b.page, "Train tickets", "600");
  // b keeps their pocket open to receive (one tab of theirs at a time holds the pocket).
  await serve(b.page);
  await c.page.reload();
  await expect(c.page.getByTestId("my-debt")).toContainText("300 CKB");
  await c.page.getByRole("button", { name: /^Pay .* 300 CKB \+ 1% fee$/ }).click();
  await expect(paidRows(c.page)).toHaveCount(1, { timeout: 300_000 });

  const hubBefore = BigInt((await hubChannel(aChannel))!.remote_balance);
  await c.page.goto(hotel.url);
  // a's pocket can take less than the 500 in one payment: the card says so and offers the part that fits.
  await expect(c.page.getByTestId("settle-fits")).toContainText("can take at most");
  const cFirst = shannons(await c.page.getByTestId("settle-amount").inputValue());
  expect(cFirst, "the receiver's room is below the debt, so the test can show parts").toBeLessThan(500n * CKB);
  await c.page.getByRole("button", { name: /^Pay .* CKB \+ 1% fee$/ }).click();
  const short = c.page.getByTestId("settle-not-enough");
  await expect(short).toBeVisible({ timeout: 60_000 });
  await expect(short).toContainText(/You need [\d.,]+ CKB more/);
  await expect(short).toContainText("Nothing was sent");
  await expect(short.getByRole("link", { name: "Add money to my pocket" })).toHaveAttribute("href", "/pocket/add");
  await c.page.screenshot({ path: `e2e-shots/${info.project.name}-58-settle-not-enough.png`, fullPage: true });
  // Nothing was asked of the hub, and nothing is on the tab for either of them.
  expect((await db.query("select count(*)::int as n from ledger_settlements where ledger_id = $1", [hotel.id])).rows[0].n).toBe(0);
  expect(BigInt((await hubChannel(aChannel))!.remote_balance)).toBe(hubBefore);
  // "Pay what fits instead" sets the part the pocket can pay.
  await short.getByRole("button", { name: /^Pay .* CKB now instead$/ }).click();
  expect(shannons(await c.page.getByTestId("settle-amount").inputValue())).toBeLessThan(cFirst);

  // 1. b pays 500 in parts: 200 first (typed), then what fits after it, each exact at the hub.
  await b.page.goto(hotel.url);
  await expect(b.page.getByTestId("settle-fits")).toContainText("can take at most");
  await b.page.getByTestId("settle-amount").fill("200");
  await expect(b.page.getByTestId("settle-breakdown")).toContainText("300 CKB stays owed");
  await b.page.screenshot({ path: `e2e-shots/${info.project.name}-59-settle-part.png`, fullPage: true });
  await b.page.getByRole("button", { name: /^Pay .* 200 CKB \+ 1% fee$/ }).click();
  await expect(paidRows(b.page)).toHaveCount(1, { timeout: 300_000 });
  await expect(b.page.locator(".alert")).toHaveCount(0);
  await expect(b.page.getByTestId("my-balance")).toHaveAttribute("data-balance", String(-300n * CKB), { timeout: 60_000 });
  await b.page.reload();
  const second = shannons(await b.page.getByTestId("settle-amount").inputValue());
  expect(second).toBeGreaterThan(0n);
  expect(second).toBeLessThan(300n * CKB);
  await b.page.getByRole("button", { name: /^Pay .* CKB \+ 1% fee$/ }).click();
  await expect(paidRows(b.page)).toHaveCount(2, { timeout: 300_000 });
  await expect(b.page.getByTestId("my-balance")).toHaveAttribute("data-balance", String(-(300n * CKB - second)), { timeout: 60_000 });
  // a received exactly the two parts; the tab counts both to the shannon.
  await expect.poll(async () => BigInt((await hubChannel(aChannel))!.remote_balance) - hubBefore, { timeout: 120_000 }).toBe(200n * CKB + second);
  const parts = (await db.query<{ amount: string }>("select amount::text from ledger_settlements where ledger_id = $1 order by created_at", [hotel.id])).rows.map((r) => BigInt(r.amount));
  expect(parts).toEqual([200n * CKB, second]);
  // a's pocket is now full: the card says so plainly and Pay waits, the rest still owed.
  await b.page.reload();
  await expect(b.page.getByTestId("settle-fits")).toContainText("can't take any more money right now");
  await expect(b.page.getByRole("button", { name: /^Pay / })).toBeDisabled();
  await b.page.screenshot({ path: `e2e-shots/${info.project.name}-60-settle-room-full.png`, fullPage: true });
  // Once something has been paid toward the tab, the expenses it settled can't change.
  const hotelEntry = (await db.query<{ id: string }>("select id from ledger_entries where ledger_id = $1", [hotel.id])).rows[0]!.id;
  const late = await a.page.request.patch(`/api/ledgers/${hotel.id}/entries/${hotelEntry}`, { data: { description: "Hotel", amount: "1", paidBy: "x", sharedBy: [] } });
  expect(late.status()).toBe(409);
  // Expenses can't change once paid against: the page offers no button for it either.
  await a.page.goto(hotel.url);
  await expect(a.page.getByRole("button", { name: "Correct Hotel" })).toHaveCount(0);

  await db.end();
  await stop();
  expect(errors).toEqual([]);
});

/** A signed-out friend opens the invite, signs up, and lands back on it (QA area E, finding 6). */
test("an invite opened signed out survives sign-up and sign-in", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(300_000);
  const errors: string[] = [];
  const owner = await signedUp(browser, info, "io", errors);
  const tab = await newTab(owner, "Picnic");

  const friend = await virtualKeyPage(browser, info, "if", errors);
  await friend.goto(tab.invite);
  await expect(friend.getByRole("link", { name: "I have Tsunagu: sign in to join" })).toHaveAttribute("href", `/signin?next=${encodeURIComponent(tab.invite)}`);
  await friend.screenshot({ path: `e2e-shots/${info.project.name}-61-invite-signed-out.png`, fullPage: true });
  await friend.getByRole("link", { name: "New here? Get Tsunagu to join" }).click();
  // A friend who came to join is a fan (ADR-170): a name and a passkey, then the pocket guide, whose
  // way back names the tab and returns to the invite (ADR-171).
  await expect(friend.getByTestId("fan-start")).toBeVisible();
  await friend.getByLabel("Your name").fill("Ina");
  await friend.getByRole("button", { name: "Make my passkey" }).click();
  await expect(friend).toHaveURL(/\/start\/pocket\?next=/, { timeout: 30_000 });
  await friend.getByRole("link", { name: "Back to the shared tab" }).click();
  await expect(friend).toHaveURL(new RegExp(`${tab.invite}$`), { timeout: 30_000 });
  await friend.getByRole("button", { name: "Join Picnic" }).click();
  await expect(friend).toHaveURL(new RegExp(`${tab.url}$`));

  // Signed in already, the sign-in link goes straight back; a foreign `next` is ignored.
  await friend.goto(`/signin?next=${encodeURIComponent(tab.invite)}`);
  await expect(friend).toHaveURL(new RegExp(`${tab.invite}$`));
  await friend.goto("/signin?next=https://evil.example/");
  await expect(friend).toHaveURL(/\/home$/);
  expect(errors).toEqual([]);
});

async function virtualKeyPage(browser: Browser, info: TestInfo, label: string, errors: string[]): Promise<Page> {
  const context = await browser.newContext(info.project.use);
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${label}: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  return page;
}

async function signedUp(browser: Browser, info: TestInfo, label: string, errors: string[]): Promise<Page> {
  const page = await virtualKeyPage(browser, info, label, errors);
  const handle = `${label}${Date.now().toString(36)}`;
  await page.goto("/start");
  await page.getByLabel("Claim your link").fill(handle);
  await page.getByRole("button", { name: `Claim mytsunagu.online/${handle}` }).click();
  await page.getByRole("button", { name: "Make my passkey" }).click();
  await expect(page).toHaveURL(/\/look$/, { timeout: 30_000 });
  await page.getByRole("button", { name: "Use Sticker" }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
  return page;
}

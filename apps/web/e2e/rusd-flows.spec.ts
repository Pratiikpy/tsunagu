import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import pg from "pg";
import { env, onTestnet, startMining } from "./helpers";
import { balanceOf, expectRusdReceipt, RUSD, rusdPerson, serve, snapshot } from "./rusd-helpers";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const PHONE_ONLY = "one run per suite";

/** A short mono WAV of a tone, so each chapter is a real playable audio file. */
function wav(seconds: number, hz: number): Buffer {
  const rate = 8000;
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 8000), 44 + i * 2);
  return b;
}

/**
 * Every payable block, bought in RUSD on the dev chain, each checked against the hub's records of
 * both RUSD channels (the creator gains the price less 1%, the payer loses exactly the price) and of
 * both CKB channels (nothing moves), with a public receipt that says RUSD.
 */
test.describe("RUSD in every block (dev chain)", () => {
  test.skip(onTestnet, "Dev chain only: testnet RUSD is not available yet (faucet)");

  test("a RUSD goal is reached by two supporters with different shares and settles exactly", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", PHONE_ONLY);
    test.setTimeout(1_800_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "rgl", errors);
    await creator.page.goto("/home/goals/new");
    await creator.page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await creator.page.getByLabel("What it's for").fill("A new sticker printer");
    await creator.page.getByLabel("Target (RUSD)").fill("10");
    await creator.page.getByLabel("Smallest share (RUSD)").fill("2");
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-40-goal-editor.png`, fullPage: true });
    await creator.page.getByRole("button", { name: "Publish goal" }).click();
    await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
    await creator.page.getByRole("link", { name: "Go to my goal" }).click();
    await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
    const id = creator.page.url().split("/").pop() as string;
    await expect(creator.page.getByTestId("order-count")).toContainText("0 of 10 RUSD");
    await serve(creator.page);

    // Two supporters, 4 RUSD and 10 RUSD. 4 alone does not reach 10; together they pass it.
    const supporters = [{ p: await rusdPerson(browser, info, "rgm", errors), share: 4n }, { p: await rusdPerson(browser, info, "rgn", errors, "50 RUSD"), share: 10n }];
    const [creatorBefore] = await snapshot([creator]);
    const supportersBefore = await snapshot(supporters.map((s) => s.p));
    for (const [i, { p, share }] of supporters.entries()) {
      await p.page.goto(`/${creator.handle}/order/${id}`);
      await expect(p.page.getByRole("group", { name: "Your share" })).toContainText("2 RUSD");
      await p.page.getByRole("group", { name: "Your share" }).getByRole("button", { name: new RegExp(`^${share} RUSD( |$)`) }).click();
      if (i === 0) await p.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-41-goal-share.png`, fullPage: true });
      await p.page.getByRole("button", { name: `Hold ${share} RUSD for the goal` }).click();
      await expect(p.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
      if (i === 0) {
        const anon = await (await browser.newContext(info.project.use)).newPage();
        await anon.goto(`/${creator.handle}`);
        await expect(anon.getByTestId("goal-card")).toContainText("4 of 10 RUSD");
        await anon.screenshot({ path: `e2e-shots/${info.project.name}-rusd-42-goal-card.png`, fullPage: true });
      }
    }
    // Held means held: nothing reached the creator yet.
    expect(await balanceOf(creator.channel)).toBe(creatorBefore!.rusd);
    await creator.page.goto(`/home/orders/${id}`);
    await expect(creator.page.getByTestId("order-count")).toHaveText("14 of 10 RUSD", { timeout: 60_000 });
    await creator.page.getByRole("button", { name: "Confirm and charge everyone" }).click();
    await expect(creator.page.getByTestId("order-done")).toContainText("Everyone's charged", { timeout: 300_000 });
    // The joiners list shows each supporter's own share, not the smallest one.
    const rows = creator.page.locator(".activity li");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "4 RUSD" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "10 RUSD" })).toHaveCount(1);
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-43-goal-done.png`, fullPage: true });

    // Hub: the creator received 3.96 + 9.9 RUSD (each share less its 1%); each supporter paid their share.
    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore!.rusd, { timeout: 120_000 }).toBe(396_000_000n + 990_000_000n);
    for (const { p } of supporters) await serve(p.page);
    for (const [i, { p, share }] of supporters.entries()) {
      await expect.poll(async () => (supportersBefore[i] as { rusd: bigint }).rusd - (await balanceOf(p.channel)), { timeout: 120_000 }).toBe(share * RUSD);
    }
    // Nothing in CKB moved, for anyone.
    const all = [creator, ...supporters.map((s) => s.p)];
    const after = await snapshot(all);
    const before = [creatorBefore!, ...supportersBefore];
    for (const [i, a] of after.entries()) expect(a.ckb, `CKB channel of person ${i}`).toBe((before[i] as { ckb: bigint }).ckb);
    // The supporter's page and a public receipt say RUSD.
    await supporters[1]!.p.page.goto(`/${creator.handle}/order/${id}`);
    await expect(supporters[1]!.p.page.getByTestId("order-paid")).toBeVisible({ timeout: 60_000 });
    await expect(supporters[1]!.p.page.locator(".card").filter({ hasText: "10 RUSD" }).first()).toBeVisible();
    await supporters[1]!.p.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-44-goal-supporter.png`, fullPage: true });
    // A goal's receipts are written as it settles, in no fixed order: read them smallest first.
    await expectRusdReceipt(browser, info, creator.handle, "goal", 0, "3.96 RUSD", "4 RUSD", "rusd-45-goal-receipt", true);
    await expectRusdReceipt(browser, info, creator.handle, "goal", 1, "9.9 RUSD", "10 RUSD", "rusd-46-goal-receipt", true);
    await stop();
    expect(errors).toEqual([]);
  });

  test("a RUSD question is held, answered, and the creator is paid exactly", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", PHONE_ONLY);
    test.setTimeout(1_500_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "rqc", errors);
    await creator.page.goto("/home/add");
    await creator.page.getByRole("button", { name: /Reply or refund/ }).click();
    await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 120_000 });
    await creator.page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await creator.page.getByLabel("Price per question (RUSD)").fill("4");
    await creator.page.getByRole("group", { name: "Days to answer" }).getByRole("button", { name: "3 days" }).click();
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-47-ask-editor.png`, fullPage: true });
    await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
    await expect(creator.page.getByTestId("home-ask-block")).toContainText("Live");
    await expect(creator.page.getByTestId("home-ask-block")).toContainText("RUSD");

    const fan = await rusdPerson(browser, info, "rqf", errors);
    const [creatorBefore, fanBefore] = await snapshot([creator, fan]);
    await fan.page.goto(`/${creator.handle}`);
    await fan.page.getByTestId("ask-block").click();
    await fan.page.getByLabel("Your question").fill("Which paper do you print the glossy sheets on?");
    await expect(fan.page.getByRole("button", { name: "Hold 4 RUSD and ask" })).toBeVisible();
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-48-ask-form.png`, fullPage: true });
    await fan.page.getByRole("button", { name: "Hold 4 RUSD and ask" }).click();
    await expect(fan.page.getByTestId("ask-thread").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 240_000 });
    await expect(fan.page.locator(".alert")).toHaveCount(0);
    const askUrl = new URL(fan.page.url()).pathname;
    expect(["waiting", "held"]).toContain(await fan.page.getByTestId("ask-thread").getAttribute("data-state"));
    await expect(fan.page.getByTestId("ask-thread")).toContainText("RUSD");
    await expect(fan.page.getByTestId("ask-thread")).not.toContainText("CKB");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-49-ask-held.png`, fullPage: true });

    // Someone else can neither read the question nor take over its hold.
    const other = await rusdPerson(browser, info, "rqo", errors);
    expect((await other.page.request.get(askUrl)).status()).toBe(404);
    const campaignId = (await fan.page.getByTestId("ask-thread").getAttribute("data-campaign-id"))!;
    expect((await other.page.request.post(`/api/campaigns/${campaignId}/join`, { headers: { "idempotency-key": "takeover" }, data: {} })).status()).toBe(403);
    // Held means held: nothing has reached the creator yet.
    expect(await balanceOf(creator.channel)).toBe(creatorBefore!.rusd);

    await creator.page.goto("/home");
    await creator.page.getByTestId("home-question").click();
    await creator.page.getByLabel("Your answer").fill("180 gsm pearl sticker paper, from the shop behind Tenjinbashi-suji.");
    await expect(creator.page.getByRole("button", { name: "Send answer and get paid 3.96 RUSD" })).toBeVisible();
    await creator.page.getByRole("button", { name: "Send answer and get paid 3.96 RUSD" }).click();
    await expect(creator.page.getByTestId("ask-paid").or(creator.page.locator(".alert"))).toBeVisible({ timeout: 300_000 });
    await expect(creator.page.locator(".alert")).toHaveCount(0);
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-50-ask-paid.png`, fullPage: true });
    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore!.rusd, { timeout: 120_000 }).toBe(396_000_000n);
    await serve(fan.page);
    await expect.poll(async () => fanBefore!.rusd - (await balanceOf(fan.channel)), { timeout: 120_000 }).toBe(4n * RUSD);
    const after = await snapshot([creator, fan]);
    expect(after[0]!.ckb).toBe(creatorBefore!.ckb);
    expect(after[1]!.ckb).toBe(fanBefore!.ckb);

    await fan.page.goto(askUrl);
    await expect(fan.page.getByTestId("ask-answer")).toContainText("180 gsm pearl");
    await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "answered");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-51-ask-answered.png`, fullPage: true });
    await expectRusdReceipt(browser, info, creator.handle, "ask", 0, "3.96 RUSD", "4 RUSD", "rusd-52-ask-receipt");
    await stop();
    expect(errors).toEqual([]);
  });

  test("a RUSD unlock is bought and opens byte for byte; the creator gets the price less 1%", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", PHONE_ONLY);
    test.setTimeout(1_200_000);
    const errors: string[] = [];
    const stop = startMining();
    const plain = Buffer.from(`TSUNAGU-RUSD-UNLOCK\n${"sticker sheet layout, batch 4\n".repeat(4000)}`);
    const creator = await rusdPerson(browser, info, "ruc", errors);
    await creator.page.goto("/home/add");
    await creator.page.getByRole("button", { name: /^Unlock/ }).click();
    await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
    await creator.page.getByLabel("File fans unlock").setInputFiles({ name: "layout-notes.txt", mimeType: "text/plain", buffer: plain });
    await creator.page.getByLabel("Title").fill("Batch 4 layout notes");
    await creator.page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await creator.page.getByLabel("Price (RUSD)").fill("3");
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-53-unlock-editor.png`, fullPage: true });
    await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
    await expect(creator.page.getByTestId("home-unlock-block").or(creator.page.locator(".alert"))).toBeVisible({ timeout: 180_000 });
    await expect(creator.page.locator(".alert")).toHaveCount(0);
    await expect(creator.page.getByTestId("home-unlock-block")).toContainText("Live");
    await serve(creator.page);

    const fan = await rusdPerson(browser, info, "ruf", errors);
    const [creatorBefore, fanBefore] = await snapshot([creator, fan]);
    await fan.page.goto(`/${creator.handle}`);
    await expect(fan.page.getByTestId("unlock-block")).toContainText("3 RUSD");
    await fan.page.getByTestId("unlock-block").click();
    await expect(fan.page.getByRole("button", { name: "Unlock for 3 RUSD" })).toBeVisible();
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-54-unlock-locked.png`, fullPage: true });
    await fan.page.getByRole("button", { name: "Unlock for 3 RUSD" }).click();
    await expect(fan.page.getByTestId("unlock-opened").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 300_000 });
    await expect(fan.page.locator(".alert")).toHaveCount(0);
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-55-unlock-opened.png`, fullPage: true });
    const href = (await fan.page.getByTestId("unlock-download").getAttribute("href"))!;
    const opened = await fan.page.evaluate(async (u) => Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer())), href);
    expect(sha(Uint8Array.from(opened))).toBe(sha(plain));
    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore!.rusd, { timeout: 120_000 }).toBe(297_000_000n);
    await expect.poll(async () => fanBefore!.rusd - (await balanceOf(fan.channel)), { timeout: 120_000 }).toBe(3n * RUSD);
    const after = await snapshot([creator, fan]);
    expect(after[0]!.ckb).toBe(creatorBefore!.ckb);
    expect(after[1]!.ckb).toBe(fanBefore!.ckb);
    await expectRusdReceipt(browser, info, creator.handle, "unlock", 0, "2.97 RUSD", "3 RUSD", "rusd-56-unlock-receipt");

    // Reopening later works without paying again; a stranger gets neither the key nor the file.
    await fan.page.reload();
    await fan.page.getByRole("button", { name: "Open it" }).click();
    await expect(fan.page.getByTestId("unlock-opened")).toBeVisible({ timeout: 120_000 });
    expect(await balanceOf(fan.channel)).toBe(fanBefore!.rusd - 3n * RUSD);
    const blockId = new URL(fan.page.url()).searchParams.get("b")!;
    const assetId = (await (await fan.page.request.get(`/api/unlocks/${blockId}/key`)).json()).assetId as string;
    const other = await rusdPerson(browser, info, "ruo", errors);
    expect((await other.page.request.get(`/api/unlocks/${blockId}/key`)).status()).toBe(403);
    expect((await other.page.request.get(`/api/unlocks/asset/${assetId}`)).status()).toBe(403);
    await stop();
    expect(errors).toEqual([]);
  });

  test("a RUSD club is joined and renewed; the creator gets each month less 1%", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", PHONE_ONLY);
    test.setTimeout(1_200_000);
    const errors: string[] = [];
    const stop = startMining();
    const db = new pg.Client({ connectionString: env.DATABASE_URL });
    await db.connect();
    const creator = await rusdPerson(browser, info, "rmc", errors);
    await creator.page.goto("/home/add");
    await creator.page.getByRole("button", { name: /^Membership/ }).click();
    await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
    await creator.page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await creator.page.getByLabel("Club name").fill("Sticker club");
    await creator.page.getByLabel("Monthly price (RUSD)").fill("3");
    await creator.page.getByLabel("Perk 1").fill("A members-only mini sheet each month");
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-57-club-editor.png`, fullPage: true });
    await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
    await expect(creator.page.getByTestId("home-club-block")).toContainText("Live", { timeout: 60_000 });
    await serve(creator.page);

    const fan = await rusdPerson(browser, info, "rmf", errors);
    const [creatorBefore, fanBefore] = await snapshot([creator, fan]);
    await fan.page.goto(`/${creator.handle}`);
    await expect(fan.page.getByTestId("club-block")).toContainText("3 RUSD");
    await fan.page.getByTestId("club-block").click();
    await expect(fan.page).toHaveURL(/\/club\?b=[0-9a-f-]{36}$/);
    const blockId = new URL(fan.page.url()).searchParams.get("b")!;
    await expect(fan.page.getByRole("button", { name: "Join for 3 RUSD" })).toBeVisible();
    await expect(fan.page.locator("main")).toContainText("3 RUSD a month");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-58-club-join.png`, fullPage: true });
    await fan.page.getByRole("button", { name: "Join for 3 RUSD" }).click();
    await expect(fan.page.locator(".alert, [data-testid='club'][data-state='active']").first()).toBeVisible({ timeout: 300_000 });
    await expect(fan.page.locator(".alert")).toHaveCount(0);
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-59-club-joined.png`, fullPage: true });
    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore!.rusd, { timeout: 120_000 }).toBe(297_000_000n);
    await expect.poll(async () => fanBefore!.rusd - (await balanceOf(fan.channel)), { timeout: 120_000 }).toBe(3n * RUSD);
    await expectRusdReceipt(browser, info, creator.handle, "membership", 0, "2.97 RUSD", "3 RUSD", "rusd-60-club-receipt");

    // A day before the month ends renewal is due; approving charges another 3 RUSD and nothing in CKB.
    await db.query("update memberships set current_period_end = now() + interval '1 day' where block_id = $1", [blockId]);
    await fan.page.goto("/clubs");
    await expect(fan.page.getByTestId("my-club")).toHaveAttribute("data-state", "renew_due");
    await expect(fan.page.getByTestId("my-club")).toContainText("RUSD");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-61-club-renew-due.png`, fullPage: true });
    await fan.page.getByTestId("my-club").click();
    await fan.page.getByRole("button", { name: "Approve 3 RUSD" }).click();
    await expect(fan.page.locator(".alert, [data-testid='club'][data-state='active']").first()).toBeVisible({ timeout: 300_000 });
    await expect(fan.page.locator(".alert")).toHaveCount(0);
    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore!.rusd, { timeout: 120_000 }).toBe(594_000_000n);
    await expect.poll(async () => fanBefore!.rusd - (await balanceOf(fan.channel)), { timeout: 120_000 }).toBe(6n * RUSD);
    expect(((await db.query("select months_paid from memberships where block_id = $1", [blockId])).rows[0] as { months_paid: number }).months_paid).toBe(2);
    const after = await snapshot([creator, fan]);
    expect(after[0]!.ckb).toBe(creatorBefore!.ckb);
    expect(after[1]!.ckb).toBe(fanBefore!.ckb);
    await creator.page.goto("/home");
    await expect(creator.page.getByTestId("home-club-block")).toContainText("1 member");
    await db.end();
    await stop();
    expect(errors).toEqual([]);
  });

  test("a RUSD invoice is paid from its link exactly once", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", PHONE_ONLY);
    test.setTimeout(900_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "ric", errors);
    await creator.page.goto("/home/invoices/new");
    await creator.page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await creator.page.getByLabel("Client", { exact: true }).fill("Kuro's owner");
    await creator.page.getByLabel("What it's for").fill("Custom sticker of a cat");
    await creator.page.getByLabel("Item 1").fill("Sticker design");
    await creator.page.getByTestId("invoice-line").nth(0).getByLabel("Qty").fill("1");
    await creator.page.getByTestId("invoice-line").nth(0).getByLabel("Price each (RUSD)").fill("4");
    await creator.page.getByRole("button", { name: "Add an item" }).click();
    await creator.page.getByLabel("Item 2").fill("Proof sheet");
    await creator.page.getByTestId("invoice-line").nth(1).getByLabel("Qty").fill("2");
    await creator.page.getByTestId("invoice-line").nth(1).getByLabel("Price each (RUSD)").fill("1");
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-62-invoice-editor.png`, fullPage: true });
    await creator.page.getByRole("button", { name: /^Create invoice/ }).click();
    await expect(creator.page).toHaveURL(/\/home\/invoices\/[0-9a-f-]{36}$/, { timeout: 60_000 });
    const billPath = new URL((await creator.page.getByTestId("pay-link").textContent())!).pathname;
    await expect(creator.page.getByTestId("bill-total")).toHaveText("6 RUSD");
    await serve(creator.page);

    const client = await rusdPerson(browser, info, "ric2", errors);
    const [creatorBefore, clientBefore] = await snapshot([creator, client]);
    await client.page.goto(billPath);
    await expect(client.page.getByTestId("bill")).toHaveAttribute("data-state", "open");
    await expect(client.page.getByRole("button", { name: "Pay 6 RUSD" })).toBeVisible();
    await client.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-63-bill.png`, fullPage: true });
    await client.page.getByRole("button", { name: "Pay 6 RUSD" }).click();
    await expect(client.page.locator(".alert, [data-testid='bill'][data-state='paid']").first()).toBeVisible({ timeout: 300_000 });
    await expect(client.page.locator(".alert")).toHaveCount(0);
    await client.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-64-bill-paid.png`, fullPage: true });
    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore!.rusd, { timeout: 120_000 }).toBe(594_000_000n);
    await expect.poll(async () => clientBefore!.rusd - (await balanceOf(client.channel)), { timeout: 120_000 }).toBe(6n * RUSD);
    const after = await snapshot([creator, client]);
    expect(after[0]!.ckb).toBe(creatorBefore!.ckb);
    expect(after[1]!.ckb).toBe(clientBefore!.ckb);
    // The public receipt linked from the bill says what was paid, in RUSD.
    const receipt = (await client.page.getByTestId("bill-paid").getByRole("link").getAttribute("href"))!;
    const anon = await (await browser.newContext(info.project.use)).newPage();
    await anon.goto(receipt);
    await expect(anon.getByTestId("receipt-amount")).toHaveText("5.94 RUSD");
    await expect(anon.locator(".ticket-body")).not.toContainText("CKB");
    await anon.screenshot({ path: `e2e-shots/${info.project.name}-rusd-65-bill-receipt.png`, fullPage: true });
    await expectRusdReceipt(browser, info, creator.handle, "invoice", 0, "5.94 RUSD", "6 RUSD", "rusd-66-bill-receipt-2");
    // Paying again is refused; the creator sees it paid, in RUSD.
    expect((await client.page.request.post(`/api/bills${billPath.replace("/bill", "")}/pay`)).status()).toBe(409);
    await creator.page.goto("/home/invoices");
    await expect(creator.page.getByTestId("invoice-row").first()).toHaveAttribute("data-state", "paid");
    await expect(creator.page.getByTestId("invoices-paid")).toContainText("6 RUSD");
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-67-invoices.png`, fullPage: true });
    await stop();
    expect(errors).toEqual([]);
  });

  test("a RUSD story plays chapter by chapter within the listener's cap", async ({ browser }, info) => {
    test.skip(info.project.name !== "phone", PHONE_ONLY);
    test.setTimeout(1_200_000);
    const errors: string[] = [];
    const stop = startMining();
    const creator = await rusdPerson(browser, info, "rpc", errors);
    await creator.page.goto("/home/add");
    await creator.page.getByRole("button", { name: /^Pay as you go/ }).click();
    await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
    await creator.page.getByLabel("Title", { exact: true }).fill("Shop walk in Osaka");
    await creator.page.getByTestId("asset-choice").getByText("RUSD", { exact: true }).click();
    await creator.page.getByLabel("Price per chapter (RUSD)").fill("2");
    for (const [i, name] of ["Leaving Tenjinbashi", "The little paper shop", "Choosing the pearl sheets", "Home to pack"].entries()) {
      await creator.page.getByLabel(`Chapter ${i + 1} title`).fill(name);
      await creator.page.getByLabel(`Chapter ${i + 1} file`).setInputFiles({ name: `ch${i + 1}.wav`, mimeType: "audio/wav", buffer: wav(2, 330 + i * 110) });
      await creator.page.getByRole("button", { name: "Add chapter" }).click();
      await expect(creator.page.getByTestId("chapter-list").locator("li")).toHaveCount(i + 1, { timeout: 60_000 });
    }
    await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-68-story-editor.png`, fullPage: true });
    await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
    await expect(creator.page.getByTestId("home-story-block")).toContainText("Live", { timeout: 60_000 });
    await serve(creator.page);

    const fan = await rusdPerson(browser, info, "rpf", errors);
    const [creatorBefore, fanBefore] = await snapshot([creator, fan]);
    await fan.page.goto(`/${creator.handle}`);
    await fan.page.getByTestId("story-block").click();
    await expect(fan.page.getByTestId("chapter").first()).toContainText("Free");
    await expect(fan.page.locator("main")).toContainText("2 RUSD per chapter");
    // Cap at 4 RUSD: chapter 1 is free, chapters 2 and 3 are bought ahead, chapter 4 is not.
    await fan.page.getByLabel("Spend cap (RUSD)").fill("4");
    await fan.page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(fan.page.locator(".alert, [data-testid='player-done']").first()).toBeVisible({ timeout: 300_000 });
    await expect(fan.page.locator(".alert")).toHaveCount(0);
    await expect(fan.page.getByTestId("player-done")).toHaveAttribute("data-spent", "400000000");
    await expect(fan.page.getByTestId("player-done")).toContainText("spend cap");
    await expect(fan.page.getByTestId("player-done")).toContainText("4 RUSD paid this time");
    await expect(fan.page.getByTestId("player-done")).not.toContainText("CKB");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-69-player-done.png`, fullPage: true });
    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore!.rusd, { timeout: 120_000 }).toBe(396_000_000n);
    await expect.poll(async () => fanBefore!.rusd - (await balanceOf(fan.channel)), { timeout: 120_000 }).toBe(4n * RUSD);

    // Resuming pays for exactly the last chapter and plays it to the end.
    await fan.page.getByRole("button", { name: "Resume at chapter 4 · 2 RUSD" }).click();
    await expect(fan.page.locator(".alert, [data-testid='player-done']").first()).toBeVisible({ timeout: 300_000 });
    await expect(fan.page.locator(".alert")).toHaveCount(0);
    await expect(fan.page.getByTestId("player-done")).toContainText("That's the whole story");
    await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-rusd-70-player-finished.png`, fullPage: true });
    await expect.poll(async () => (await balanceOf(creator.channel)) - creatorBefore!.rusd, { timeout: 120_000 }).toBe(594_000_000n);
    await expect.poll(async () => fanBefore!.rusd - (await balanceOf(fan.channel)), { timeout: 120_000 }).toBe(6n * RUSD);
    const after = await snapshot([creator, fan]);
    expect(after[0]!.ckb).toBe(creatorBefore!.ckb);
    expect(after[1]!.ckb).toBe(fanBefore!.ckb);
    // Three paid chapters, three receipts in RUSD.
    await expectRusdReceipt(browser, info, creator.handle, "metered", 2, "1.98 RUSD", "2 RUSD", "rusd-71-story-receipt");
    await stop();
    expect(errors).toEqual([]);
  });
});

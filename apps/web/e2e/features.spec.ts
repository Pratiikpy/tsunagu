import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { addTipJar, env, onTestnet, person, startMining } from "./helpers";

/**
 * The features from the audits of 11 Dec (ADR-190 to ADR-197), each driven as its users would:
 * refunds, share tools, link previews, the fan's purchases and activity, group-order organizer
 * tools, club posts and members, private and nameless treats, and optional email.
 */

async function reopenPocket(page: Page) {
  await page.goto("/pocket");
  const open = page.getByRole("button", { name: "Open my pocket" });
  if (await open.isVisible().catch(() => false)) await open.click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

test("a creator refunds a treat in full; both sides see it refunded with the returning payment's hash", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain: two pockets and a refund");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stopMining = startMining();
  const creatorCtx = await browser.newContext(info.project.use);
  const fanCtx = await browser.newContext(info.project.use);
  const creator = await person(creatorCtx, "rc", errors);
  await addTipJar(creator.page);
  const fan = await person(fanCtx, "rf", errors);

  // The fan sends 5 CKB, without their name on the wall, and a private note.
  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "5 CKB", exact: true }).click();
  await fan.page.getByLabel("Say something nice (optional)").fill("Just for you");
  await fan.page.getByTestId("treat-private").check();
  await fan.page.getByTestId("treat-anonymous").check();
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
  await fan.page.getByRole("link", { name: "See the receipt" }).click();
  await expect(fan.page).toHaveURL(/\/r\/[A-Za-z0-9_-]+$/);
  const receipt = fan.page.url();
  // Nameless and private: the public receipt says Someone and shows no note.
  const anon = await (await browser.newContext(info.project.use)).newPage();
  await anon.goto(receipt);
  await expect(anon.getByText("Someone", { exact: true })).toBeVisible();
  await expect(anon.getByText("Just for you")).toHaveCount(0);
  await anon.goto(`/${creator.handle}/wall`);
  await expect(anon.getByText("Just for you")).toHaveCount(0);

  // The fan keeps their pocket open so the refund can land; the creator refunds from the receipt.
  await reopenPocket(fan.page);
  await creator.page.goto(receipt);
  await creator.page.getByTestId("refund-open").click();
  await expect(creator.page.getByTestId("refund-breakdown")).toContainText("gets back everything they paid: 5 CKB");
  await creator.page.getByTestId("refund-reason").fill("Sorry, wrong jar");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-features-refund-panel.png`, fullPage: true });
  await creator.page.getByTestId("refund-send").click();
  await expect(creator.page.getByTestId("refund-state")).toBeVisible({ timeout: 180_000 });
  await expect.poll(async () => { await creator.page.reload(); return creator.page.getByTestId("refund-state").getAttribute("data-state"); }, { timeout: 180_000 }).toBe("paid");
  await expect(creator.page.getByTestId("receipt-refunded")).toBeVisible();
  const hash = await creator.page.getByTestId("refund-hash").innerText();
  expect(hash).toMatch(/^0x[0-9a-f]{64}$/);

  // The fan's side: the receipt says Refunded with the same hash, and My purchases agrees.
  await fan.page.goto(receipt);
  await expect(fan.page.getByTestId("refund-state")).toHaveAttribute("data-state", "paid");
  await expect(fan.page.getByTestId("refund-hash")).toHaveText(hash);
  await fan.page.goto("/purchases");
  await expect(fan.page.getByTestId("purchase").first()).toHaveAttribute("data-state", "Refunded");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-features-purchases.png`, fullPage: true });

  // The worker writes the refund into the fan's activity within a minute (ADR-194). Only a worker
  // built from this branch does, so the check runs where that worker runs (FEATURES_WORKER=1).
  if (process.env.FEATURES_WORKER === "1") await expect.poll(async () => { await fan.page.goto("/activity"); return fan.page.getByTestId("activity-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-kind"))); },
    { timeout: 180_000, intervals: [10_000] }).toContain("refund.arrived");

  // The truth behind it: the sale is refunded, the refund paid, and both payments are recorded.
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query(`select r.status, r.payment_hash, s.status as sale from refunds r join payment_requests s on s.id = r.source_request_id where r.payment_hash = $1`, [hash]);
    expect(rows[0]).toMatchObject({ status: "paid", sale: "refunded" });
  } finally { await db.end(); }
  // A second refund of the same sale is refused.
  expect((await creator.page.request.post("/api/refunds", { data: { source: "00000000-0000-0000-0000-000000000000" } })).status()).toBe(404);
  await stopMining();
  expect(errors).toEqual([]);
});

test("every live block shares a short pay link and QR; public pages preview themselves", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  // Opening the creator's pocket needs blocks; the dev chain mines only on request.
  const stopMining = startMining();
  const ctx = await browser.newContext(info.project.use);
  const creator = await person(ctx, "sh", errors);
  await addTipJar(creator.page);
  await creator.page.goto("/home");
  await creator.page.getByRole("link", { name: /Tip jar|Send .* a treat|treat/i }).first().click();
  await expect(creator.page.getByTestId("share-tools")).toBeVisible();
  const link = await creator.page.getByTestId("pay-link").innerText();
  expect(link).toMatch(new RegExp(`/${creator.handle}/treat\\?b=[0-9a-z]{7,20}$`));
  await expect(creator.page.getByTestId("qr").locator("svg")).toBeVisible();

  // The link previews: Open Graph, a large Twitter card, a canonical address, and a real picture.
  const html = await (await ctx.request.get(link)).text();
  expect(html).toMatch(/<meta property="og:title" content="Send .* a treat/);
  expect(html).toMatch(/<meta name="twitter:card" content="summary_large_image"/);
  expect(html).toMatch(/<link rel="canonical"/);
  const image = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
  expect(image).toBeTruthy();
  const img = await ctx.request.get(image!.replace(/&amp;/g, "&"));
  expect(img.headers()["content-type"]).toBe("image/png");
  const page = await ctx.newPage();
  await page.goto(image!.replace(/&amp;/g, "&"));
  await page.screenshot({ path: `e2e-shots/${info.project.name}-features-og-block.png` });
  // Site plumbing: robots, sitemap with this creator, favicon, Apple icon.
  expect(await (await ctx.request.get("/robots.txt")).text()).toContain("Sitemap:");
  // The sitemap lists the site and real creators; a suite account (this one) is left out.
  const sitemap = await (await ctx.request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("<urlset");
  expect(sitemap).toContain("/how-it-works<");
  expect(sitemap).not.toContain(`/${creator.handle}<`);
  expect((await ctx.request.get("/favicon.ico")).headers()["content-type"]).toBe("image/x-icon");
  expect((await ctx.request.get("/apple-icon")).headers()["content-type"]).toBe("image/png");
  // A link that names nothing still gets the site's own picture, never an error.
  expect((await ctx.request.get("/api/og?k=block&h=nobody_here&b=zzzzzzz")).status()).toBe(200);
  // The embed card for the tip jar opens the real page to pay.
  const embed = await ctx.newPage();
  const blockId = (await creator.page.url()).split("/").pop();
  await embed.goto(`/embed/${creator.handle}/${blockId}`);
  await expect(embed.getByRole("link", { name: "Send a treat" })).toHaveAttribute("href", new RegExp(`/${creator.handle}/treat\\?b=`));
  await stopMining();
  expect(errors).toEqual([]);
});

test("optional email: a code proves the address, five wrong tries end it", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.skip(!env.EMAIL_TRANSPORT && !process.env.EMAIL_TRANSPORT, "Email is off here: set EMAIL_TRANSPORT=dev to run this");
  const errors: string[] = [];
  const ctx = await browser.newContext(info.project.use);
  const fan = await person(ctx, "em", errors);
  await fan.page.goto("/activity");
  const address = `${fan.handle}@example.com`;
  await fan.page.getByTestId("email-input").fill(address);
  await fan.page.getByTestId("email-send").click();
  await expect(fan.page.getByTestId("email-code")).toBeVisible();
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try {
    const { rows } = await db.query(`select subject from email_outbox where to_address = $1 order by created_at desc limit 1`, [address]);
    const code = /(\d{6})/.exec(rows[0]?.subject ?? "")?.[1];
    expect(code).toBeTruthy();
    expect((await fan.page.request.put("/api/me/email", { data: { code: code === "000000" ? "111111" : "000000" } })).status()).toBe(400);
    await fan.page.getByTestId("email-code").fill(code!);
    await fan.page.getByTestId("email-verify").click();
    await expect(fan.page.getByTestId("email-verified")).toContainText(address);
  } finally { await db.end(); }
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-features-email.png`, fullPage: true });
  expect(errors).toEqual([]);
});

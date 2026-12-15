/**
 * Footage for the product film: every frame comes from the real app on the dev chain, with real
 * pockets and real Fiber payments. Each phone is its own browser context, recorded at the size it is
 * shown (390 × 844), with a touch mark drawn where it is tapped. Each moment worth cutting to is
 * written to markers.json as milliseconds from the start of that phone's video.
 */
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { hubChannel, startMining } from "../e2e/helpers";

const OUT = process.env.FILM_OUT ?? "film/out";
const PHONE = { width: 390, height: 844 };
const HANDLES = (process.env.FILM_HANDLES ?? "hana,hanastudio,hana_makes,hanaworks,hana_draws").split(",");

/** A soft ring where a finger touches: headless Chromium draws no pointer of its own. */
const TOUCH = `
addEventListener("pointerdown", (e) => {
  const d = document.createElement("div");
  d.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;left:" + (e.clientX - 22) + "px;top:" + (e.clientY - 22) +
    "px;width:44px;height:44px;border-radius:50%;background:rgba(46,36,48,.18);border:2px solid rgba(46,36,48,.35);transition:transform .45s ease-out,opacity .45s ease-out";
  document.documentElement.appendChild(d);
  requestAnimationFrame(() => { d.style.transform = "scale(1.6)"; d.style.opacity = "0"; });
  setTimeout(() => d.remove(), 600);
}, true);`;

type Mark = { t: number; label: string; data?: Record<string, string> };
const marks: Record<string, Mark[]> = {};
const starts: Record<string, number> = {};
const contexts: Array<{ role: string; ctx: BrowserContext; page: Page }> = [];

function mark(role: string, label: string, data?: Record<string, string>) {
  (marks[role] ??= []).push({ t: Date.now() - (starts[role] ?? Date.now()), label, ...(data ? { data } : {}) });
}
const beat = (ms: number) => new Promise((r) => setTimeout(r, ms));
const type = (l: Locator, text: string) => l.pressSequentially(text, { delay: 55 });

/** A recorded phone with a passkey authenticator. */
async function phone(browser: Browser, role: string): Promise<Page> {
  mkdirSync(join(OUT, "raw"), { recursive: true });
  const ctx = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 1, isMobile: true, hasTouch: true, recordVideo: { dir: join(OUT, "raw"), size: PHONE } });
  await ctx.addInitScript(TOUCH);
  const page = await ctx.newPage();
  starts[role] = Date.now();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  contexts.push({ role, ctx, page });
  return page;
}

/** A joiner who signs up the way a fan does (a name, no page of their own), off camera. */
async function fanJoin(browser: Browser, name: string, path: string) {
  const ctx = await browser.newContext({ viewport: PHONE });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  await page.goto(`/start?next=${encodeURIComponent(path)}`);
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: "Make my passkey" }).click();
  await expect(page).toHaveURL(/\/start\/pocket\?next=/, { timeout: 60_000 });
  await fundUntil(page, page.getByTestId("guide-done"));
  await page.goto(path);
  await page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
  await expect(page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
  return ctx;
}

const TESTNET = process.env.TSUNAGU_TESTNET === "1";

/**
 * Presses whichever funding step the page offers (dev chain: the test wallet; testnet: a QA wallet,
 * then its approval) until `done` shows. Each button is pressed once per appearance.
 */
async function fundUntil(page: Page, done: Locator, timeout = 900_000) {
  const steps = [/^500 CKB(\s|$)/, /Use a QA test wallet \(testnet\)/, /^Use the test wallet/, /^Open my pocket$/, /^Approve in the test wallet$/];
  const pressed = new Set<string>();
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await done.isVisible().catch(() => false)) return;
    for (const name of steps) {
      const b = page.getByRole("button", { name }).first();
      const key = `${page.url()}|${name}`;
      if (!pressed.has(key) && await b.isVisible().catch(() => false) && await b.isEnabled().catch(() => false)) {
        await b.click().catch(() => undefined);
        pressed.add(key);
        await beat(900);
      }
    }
    await beat(1500);
  }
  await expect(done).toBeVisible({ timeout: 1_000 });
}

async function openPocket(page: Page) {
  await page.goto("/pocket");
  if (await page.getByTestId("balance").isVisible({ timeout: 4_000 }).catch(() => false)) return;
  await fundUntil(page, page.getByTestId("balance"));
}

test("film footage", async ({ browser }) => {
  const stop = startMining();
  const errors: string[] = [];
  try {
    // 1. A creator claims her page: passkey, a look, a tip jar.
    const c = await phone(browser, "creator");
    await c.goto("/");
    mark("creator", "landing");
    await beat(2500);
    for (let i = 0; i < 6; i++) { await c.mouse.wheel(0, 160); await beat(250); }
    await beat(800);
    await c.goto("/start");
    mark("creator", "start");
    let handle = "";
    for (const h of HANDLES) {
      await c.getByLabel("Claim your link").fill("");
      await type(c.getByLabel("Claim your link"), h);
      // Wait for the name check to answer, then keep the first name that is free.
      await c.locator(".pill.ok, .pill.no").first().waitFor({ timeout: 30_000 });
      if (await c.locator(".pill.ok").count()) { handle = h; break; }
    }
    expect(handle).not.toBe("");
    await beat(700);
    await c.getByRole("button", { name: `Claim tsunagu/${handle}` }).click();
    mark("creator", "claimed", { handle });
    await beat(1500);
    await c.getByRole("button", { name: "Make my key" }).click();
    mark("creator", "passkey");
    await expect(c).toHaveURL(/\/look$/, { timeout: 60_000 });
    mark("creator", "look");
    await beat(1800);
    await c.getByRole("radio", { name: "Sticker" }).click();
    await beat(600);
    await c.getByRole("button", { name: "Use Sticker" }).click();
    await expect(c).toHaveURL(/\/home$/, { timeout: 60_000 });
    mark("creator", "home");
    await beat(2500);
    await c.goto("/home/add");
    mark("creator", "add-blocks");
    await beat(1200);
    for (let i = 0; i < 8; i++) { await c.mouse.wheel(0, 180); await beat(300); }
    await beat(800);
    for (let i = 0; i < 8; i++) { await c.mouse.wheel(0, -180); await beat(120); }
    await c.getByRole("button", { name: /Tip jar/ }).click();
    await expect(c.getByRole("heading", { name: "Tip jar" })).toBeVisible();
    mark("creator", "tipjar-editor");
    await beat(2000);
    await c.getByRole("button", { name: /Save and put it on my page|Save tip jar/ }).click();
    await expect(c).toHaveURL(/\/home$/, { timeout: 60_000 });
    mark("creator", "tipjar-saved");
    await beat(1500);
    await openPocket(c);
    mark("creator", "pocket-open");
    const creatorChannel = (await c.getByTestId("balance").getAttribute("data-channel-id"))!;
    const fundingTx = ((await hubChannel(creatorChannel)) as unknown as { channel_outpoint?: string } | undefined)?.channel_outpoint ?? "";
    mark("creator", "channel", { channel: creatorChannel, outpoint: fundingTx });
    await beat(2500);

    // 2. A fan finds the link, gets a pocket on the way, and sends a treat with a note.
    const f = await phone(browser, "fan");
    await f.goto(`/${handle}`);
    mark("fan", "page");
    await beat(2500);
    await f.goto(`/${handle}/treat`);
    mark("fan", "treat");
    await beat(1200);
    await f.getByRole("button", { name: /^10 CKB(\s|$)/ }).click();
    await beat(600);
    await type(f.getByLabel("Say something nice (optional)"), "Your cat stickers made my week!");
    await beat(800);
    await f.getByRole("link", { name: "Get a pocket to send a treat" }).click();
    await expect(f.getByTestId("fan-start")).toBeVisible();
    mark("fan", "fan-start");
    await beat(1200);
    await type(f.getByLabel("Your name"), "Aiko");
    await beat(500);
    await f.getByRole("button", { name: "Make my passkey" }).click();
    await expect(f).toHaveURL(/\/start\/pocket\?next=/, { timeout: 60_000 });
    mark("fan", "fan-pocket-guide");
    await beat(1500);
    mark("fan", "fan-opening");
    await fundUntil(f, f.getByTestId("guide-done"));
    mark("fan", "fan-pocket-ready");
    await beat(2000);
    await f.getByTestId("guide-return").click();
    await expect(f.getByLabel("Say something nice (optional)")).toHaveValue("Your cat stickers made my week!");
    mark("fan", "back-to-treat");
    await beat(1500);
    await f.getByRole("button", { name: "Send 10 CKB treat" }).click();
    mark("fan", "send-tip");
    await expect(f.getByTestId("tip-paid")).toBeVisible({ timeout: 600_000 });
    mark("fan", "tip-paid");
    await beat(3500);
    await c.goto(`/${handle}/wall`);
    mark("creator", "wall");
    await beat(3500);
    await c.goto("/home");
    mark("creator", "home-after-tip");
    await beat(3000);

    // 3. A group order: held money, filled, everyone charged together.
    await c.goto("/home/orders/new");
    mark("creator", "order-new");
    await beat(1000);
    await type(c.getByLabel("What are you ordering?"), "Sticker sheet, batch 2");
    await c.getByLabel("Price per person (CKB)").fill("");
    await type(c.getByLabel("Price per person (CKB)"), "20");
    await c.getByLabel("People needed").fill("");
    await type(c.getByLabel("People needed"), "3");
    await beat(500);
    await c.getByRole("button", { name: "3 days", exact: true }).click();
    await beat(800);
    await c.getByRole("button", { name: "Publish group order" }).click();
    await expect(c).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
    mark("creator", "order-share");
    await beat(3000);
    await c.getByRole("link", { name: "Go to my order" }).click();
    await expect(c).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
    const orderId = c.url().split("/").pop() as string;
    mark("creator", "order-page", { orderId });
    await beat(2500);
    await openPocket(c);
    mark("creator", "serving");

    await f.goto(`/${handle}/order/${orderId}`);
    mark("fan", "order-join");
    await beat(2500);
    await f.getByRole("button", { name: /Hold .* CKB and join/ }).click();
    mark("fan", "order-hold");
    await expect(f.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
    mark("fan", "order-held");
    await beat(3500);
    // Two more joiners, off camera.
    for (const name of ["Ken", "Mei"]) {
      await fanJoin(browser, name, `/${handle}/order/${orderId}`);
      mark("fan", `joined-${name}`);
    }
    await f.reload();
    mark("fan", "order-full");
    await beat(3500);
    await c.goto(`/home/orders/${orderId}`);
    await expect(c.getByTestId("order-filled")).toBeVisible({ timeout: 120_000 });
    mark("creator", "order-filled");
    await beat(3000);
    await c.getByRole("button", { name: "Confirm and charge everyone" }).click();
    mark("creator", "charge");
    await expect(c.getByTestId("order-done")).toBeVisible({ timeout: 300_000 });
    mark("creator", "order-done");
    await beat(4000);
    await openPocket(f);
    await f.goto(`/${handle}/order/${orderId}`);
    await expect(f.getByTestId("order-paid")).toBeVisible({ timeout: 120_000 });
    mark("fan", "order-paid");
    await beat(3500);

    // 4. An order that doesn't happen: closed, and the money comes back by itself.
    await c.goto("/home/orders/new");
    await c.getByLabel("What are you ordering?").fill("Tote bag pre-order");
    await c.getByLabel("Price per person (CKB)").fill("15");
    await c.getByLabel("People needed").fill("10");
    await c.getByRole("button", { name: "3 days", exact: true }).click();
    await c.getByRole("button", { name: "Publish group order" }).click();
    await expect(c).toHaveURL(/\/share$/, { timeout: 120_000 });
    await c.getByRole("link", { name: "Go to my order" }).click();
    await expect(c).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
    const toteId = c.url().split("/").pop() as string;
    await openPocket(c);
    await f.goto(`/${handle}/order/${toteId}`);
    mark("fan", "tote-join");
    await beat(2000);
    await f.getByRole("button", { name: /Hold .* CKB and join/ }).click();
    await expect(f.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
    mark("fan", "tote-held");
    await beat(3000);
    await c.goto(`/home/orders/${toteId}`);
    mark("creator", "tote-page");
    await beat(2000);
    await c.getByRole("button", { name: "Close early and refund everyone" }).click();
    await beat(1500);
    await c.getByRole("button", { name: "Close and refund everyone" }).click();
    mark("creator", "tote-close");
    await expect(c.getByTestId("order-refunded")).toBeVisible({ timeout: 300_000 });
    mark("creator", "tote-refunded");
    await beat(3000);
    await openPocket(f);
    mark("fan", "tote-pocket");
    await beat(2500);
    await f.goto(`/${handle}/order/${toteId}`);
    await expect(f.getByTestId("order-returned")).toBeVisible({ timeout: 180_000 });
    mark("fan", "tote-returned");
    await beat(4000);

    // 5. A paid question: held until it's answered.
    await c.goto("/home/add");
    await c.getByRole("button", { name: /Reply or refund/ }).click();
    await c.getByLabel("Price per question (CKB)").fill("10");
    await c.getByRole("group", { name: "Days to answer" }).getByRole("button", { name: "3 days" }).click();
    await c.getByRole("button", { name: "Save and put it on my page" }).click();
    await expect(c).toHaveURL(/\/home$/, { timeout: 60_000 });
    await f.goto(`/${handle}`);
    mark("fan", "ask-page");
    await beat(1500);
    await f.getByTestId("ask-block").click();
    await beat(1000);
    await type(f.getByLabel("Your question"), "Which paper do you print the glossy sheets on?");
    await beat(600);
    await f.getByRole("button", { name: "Hold 10 CKB and ask" }).click();
    mark("fan", "ask-hold");
    await expect(f.getByTestId("ask-thread")).toBeVisible({ timeout: 600_000 });
    mark("fan", "ask-held");
    const askUrl = new URL(f.url()).pathname;
    await beat(3000);
    await c.goto("/home");
    mark("creator", "ask-home");
    await beat(2000);
    await c.getByTestId("home-question").click();
    await beat(1200);
    await type(c.getByLabel("Your answer"), "180 gsm pearl sticker paper!");
    await beat(600);
    await c.getByRole("button", { name: /Send answer and get paid/ }).click();
    mark("creator", "ask-answer");
    await expect(c.getByTestId("ask-paid")).toBeVisible({ timeout: 300_000 });
    mark("creator", "ask-paid");
    await beat(3500);
    await f.goto(askUrl);
    mark("fan", "ask-answered");
    await beat(3500);

    // 6. The creator's money: pocket and stats.
    await c.goto("/pocket");
    mark("creator", "pocket-end");
    await beat(3000);
    await c.goto("/money");
    mark("creator", "money");
    await beat(3500);
    await c.goto(`/${handle}`);
    mark("creator", "page-end");
    for (let i = 0; i < 6; i++) { await c.mouse.wheel(0, 160); await beat(300); }
    await beat(2000);
    writeFileSync(join(OUT, "handle.txt"), handle);
  } finally {
    await stop();
    for (const { role, ctx, page } of contexts) {
      await ctx.close();
      const p = await page.video()?.path();
      if (p) renameSync(p, join(OUT, `${role}.webm`));
    }
    writeFileSync(join(OUT, "markers.json"), JSON.stringify({ marks, errors }, null, 2));
  }
});

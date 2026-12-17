import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";
import { addTipJar, env, onTestnet, person, startMining } from "./helpers";

/**
 * Fans are not creators (ADR-170) and come back to exactly what they were paying for (ADR-171): a
 * visitor sent a creator's link signs up with a name and a passkey, opens a pocket, returns to the
 * treat with the amount and note they typed, and pays. They get a fan home, no public page, and an
 * treat sent without a name names nobody on the wall (ADR-195, from the features work). A group order's sign-up returns to the order.
 */

async function withKey(context: BrowserContext, label: string, errors: string[], prf = true): Promise<Page> {
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${label}: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: prf } });
  return page;
}

async function handleOf(name: string): Promise<string | null | undefined> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try {
    const r = await db.query<{ handle: string | null }>("select handle from users where display_name = $1 order by created_at desc limit 1", [name]);
    return r.rows[0]?.handle;
  } finally {
    await db.end();
  }
}

test("a fan signs up with a name, opens a pocket, comes back to the treat as typed, and pays", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: the dev funder fills the new pocket");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "fc", errors);
  await addTipJar(creator.page);

  const fanName = `Aiko ${Date.now().toString(36)}`;
  const fan = await withKey(await browser.newContext(info.project.use), "fan", errors);
  await fan.goto(`/${creator.handle}/treat`);
  await fan.getByRole("button", { name: /^10 CKB(\s|$)/ }).click();
  await fan.getByLabel("Say something nice (optional)").fill("Your cat stickers made my week!");
  await fan.getByRole("link", { name: "Get a pocket to send a treat" }).click();

  // The fan path: no link to claim, no look to pick (ADR-170).
  await expect(fan.getByTestId("fan-start")).toBeVisible();
  await expect(fan.getByLabel("Claim your link")).toHaveCount(0);
  await fan.getByLabel("Your name").fill(fanName);
  await fan.getByRole("button", { name: "Make my passkey" }).click();
  await expect(fan).toHaveURL(/\/start\/pocket\?next=/, { timeout: 30_000 });
  expect(await handleOf(fanName)).toBeNull();

  // On the dev chain the guide may start at "Open your pocket" (the test wallet is already chosen).
  const useTest = fan.getByRole("button", { name: "Use the test wallet" });
  await fan.getByRole("button", { name: /Use the test wallet|Open my pocket/ }).first().waitFor();
  if (await useTest.count()) await useTest.click();
  await fan.getByRole("button", { name: "Open my pocket" }).click();
  await expect(fan.getByTestId("guide-done")).toBeVisible({ timeout: 240_000 });
  const back = fan.getByTestId("guide-return");
  await expect(back).toContainText("treat");
  await back.click();

  // Exactly as typed (ADR-171).
  await expect(fan.getByRole("button", { name: /^10 CKB(\s|$)/ })).toHaveAttribute("aria-pressed", "true");
  await expect(fan.getByLabel("Say something nice (optional)")).toHaveValue("Your cat stickers made my week!");
  await fan.getByTestId("treat-anonymous").check();
  await fan.getByRole("button", { name: "Send 10 CKB treat" }).click();
  await expect(fan.getByTestId("tip-paid")).toBeVisible({ timeout: 240_000 });

  // The wall names nobody; the fan's own receipt speaks to them.
  await fan.goto(`/${creator.handle}/wall`);
  await expect(fan.getByText("Your cat stickers made my week!")).toBeVisible();
  await expect(fan.getByText(fanName)).toHaveCount(0);
  await expect(fan.getByText("Someone").first()).toBeVisible();

  // A fan home, with no creator tools, and no public page.
  await fan.goto("/home");
  await expect(fan.getByTestId("fan-home-page")).toBeVisible();
  await expect(fan.getByTestId("fan-creators")).toContainText("Visit");
  await expect(fan.getByText("Earned so far")).toHaveCount(0);
  await expect(fan.getByTestId("become-creator")).toBeVisible();
  await fan.screenshot({ path: `e2e-shots/${info.project.name}-fan-home.png`, fullPage: true });

  // A drafted note never outlives its payment.
  await fan.goto(`/${creator.handle}/treat`);
  await expect(fan.getByLabel("Say something nice (optional)")).toHaveValue("");
  await stop();
  expect(errors).toEqual([]);
});

test("signing up from a group order comes back to that order", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "fo", errors);
  await creator.page.goto("/home/orders/new");
  await creator.page.getByLabel("What are you ordering?").fill("Sticker sheet set");
  await creator.page.getByLabel(/Price per person/).fill("8");
  await creator.page.getByLabel("People needed").fill("2");
  await creator.page.getByRole("button", { name: "Publish group order" }).click();
  await expect(creator.page).toHaveURL(/\/share$/, { timeout: 120_000 });
  const orderId = creator.page.url().split("/").at(-2)!;

  const visitor = await withKey(await browser.newContext(info.project.use), "visitor", errors);
  await visitor.goto(`/${creator.handle}/order/${orderId}`);
  const join = visitor.getByRole("link", { name: "Get a Tsunagu pocket to join" });
  await expect(join).toHaveAttribute("href", `/start?next=${encodeURIComponent(`/${creator.handle}/order/${orderId}`)}`);
  await join.click();
  await expect(visitor.getByTestId("fan-start")).toBeVisible();
  await expect(visitor.getByRole("heading", { level: 1 })).toContainText("Pay");
  await stop();
  expect(errors).toEqual([]);
});

test("a passkey without PRF keeps its backup in this browser, opens a pocket and pays (ADR-230)", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: the dev funder fills the new pocket");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "fp", errors);
  await addTipJar(creator.page);

  const fan = await withKey(await browser.newContext(info.project.use), "fan", errors, false);
  await fan.goto(`/${creator.handle}/treat`);
  await fan.getByRole("button", { name: /^10 CKB(\s|$)/ }).click();
  await fan.getByRole("link", { name: "Get a pocket to send a treat" }).click();
  await fan.getByLabel("Your name").fill(`Ren ${Date.now().toString(36)}`);
  await fan.getByRole("button", { name: "Make my passkey" }).click();

  // Told plainly, with a way on that works on this computer.
  await expect(fan.getByTestId("weak-passkey")).toBeVisible();
  await fan.screenshot({ path: `e2e-shots/${info.project.name}-weak-passkey-keep.png`, fullPage: true });
  await fan.getByRole("button", { name: "Keep the backup in this browser" }).click();
  await expect(fan).toHaveURL(/\/start\/pocket\?next=/, { timeout: 30_000 });

  const useTest = fan.getByRole("button", { name: "Use the test wallet" });
  await fan.getByRole("button", { name: /Use the test wallet|Open my pocket/ }).first().waitFor();
  if (await useTest.count()) await useTest.click();
  await fan.getByRole("button", { name: "Open my pocket" }).click();
  await expect(fan.getByTestId("guide-done")).toBeVisible({ timeout: 240_000 });
  await fan.getByTestId("guide-return").click();

  await fan.getByRole("button", { name: "Send 10 CKB treat" }).click();
  await expect(fan.getByTestId("tip-paid")).toBeVisible({ timeout: 240_000 });

  // The pocket screen opens with the same browser-held key.
  await fan.goto("/pocket");
  await expect(fan.getByText(/can't lock a pocket's backup/)).toHaveCount(0);
  await stop();
  expect(errors).toEqual([]);
});

import { expect, test, type Page } from "@playwright/test";
import { hubChannel, person, startMining } from "./helpers";

/** A request block of the given kind, live on the creator's page; returns the block id. */
async function addRequestBlock(page: Page, kind: "Commission" | "Booking", price: string, setup?: (page: Page) => Promise<void>): Promise<void> {
  await page.goto("/home/add");
  await page.getByRole("button", { name: /Reply or refund/ }).click();
  await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  await page.getByRole("group", { name: "What fans ask for" }).getByRole("button", { name: kind }).click();
  await page.getByLabel(`Price per ${kind === "Booking" ? "session" : "commission"} (CKB)`).fill(price);
  if (setup) await setup(page);
  await page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(page.getByTestId("home-ask-block")).toContainText("Live");
}

async function openPocket(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

/**
 * Commission: the brief is held; the creator delivers a message and a file encrypted on her device;
 * she is paid exactly; the fan's device decrypts the piece byte for byte, and only once paid.
 */
test("a commission is held, delivered with an encrypted file, paid, and opens for the fan", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "cm", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  await addRequestBlock(creator.page, "Commission", "25");
  await openPocket(creator.page);

  const fan = await person(await browser.newContext(info.project.use), "cn", errors);
  await fan.page.goto(`/${creator.handle}`);
  await expect(fan.page.getByTestId("ask-block")).toContainText("Delivered in 7 days, or you aren't charged");
  await fan.page.getByTestId("ask-block").click();
  await fan.page.getByLabel("Describe what you'd like").fill("A sticker of my cat Mochi, sleeping on a stack of books. Pastel, please.");
  await fan.page.getByRole("button", { name: "Hold 25 CKB and request" }).click();
  await expect(fan.page.getByTestId("ask-thread").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 180_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "held", { timeout: 120_000 });
  const askPath = new URL(fan.page.url()).pathname;
  // Before payment, the fan cannot fetch the piece.
  expect((await fan.page.request.get(`/api${askPath}/delivery`)).status()).toBe(404);

  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);
  const piece = Buffer.from(Array.from({ length: 200_000 }, (_, i) => (i * 31 + 7) % 256));
  await creator.page.goto(askPath);
  await creator.page.getByLabel("Your piece", { exact: true }).setInputFiles({ name: "mochi-sticker.png", mimeType: "image/png", buffer: piece });
  await creator.page.getByLabel("A message with your piece").fill("Here is Mochi! Print at 5 cm for the best look.");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-80-commission-deliver.png`, fullPage: true });
  await creator.page.getByRole("button", { name: "Deliver and get paid 24.75 CKB" }).click();
  await expect(creator.page.getByTestId("ask-paid").or(creator.page.locator(".alert"))).toBeVisible({ timeout: 300_000 });
  await expect(creator.page.locator(".alert")).toHaveCount(0);
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(2_475_000_000n);

  // The server holds only ciphertext.
  const stored = Buffer.from(await (await creator.page.request.get(`/api${askPath}/delivery`)).body());
  expect(stored.subarray(0, 4).toString()).toBe("TSU1");
  expect(stored.includes(piece.subarray(1000, 1064))).toBe(false);

  await fan.page.reload();
  await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "answered");
  await expect(fan.page.getByTestId("ask-answer")).toContainText("Here is Mochi!");
  await fan.page.getByRole("button", { name: "Open your piece" }).click();
  const save = fan.page.getByTestId("ask-download");
  await expect(save).toBeVisible({ timeout: 120_000 });
  const download = await Promise.all([fan.page.waitForEvent("download"), save.click()]).then(([d]) => d);
  const got = await download.createReadStream().then(async (s) => { const parts: Buffer[] = []; for await (const c of s) parts.push(c as Buffer); return Buffer.concat(parts); });
  expect(got.equals(piece)).toBe(true);
  expect(download.suggestedFilename()).toBe("mochi-sticker.png");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-81-commission-opened.png`, fullPage: true });
  await stop();
  expect(errors).toEqual([]);
});

/**
 * Booking: a time is held by one fan (a second can't take it); the creator marks it done once the
 * session has started and is paid; a second booking she can't make goes straight back.
 */
test("a booking holds one time, is paid when the session is marked done, and a declined one goes back", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "bk", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const fan = await person(await browser.newContext(info.project.use), "bl", errors);
  const second = await person(await browser.newContext(info.project.use), "bm", errors);

  // Two times: one starting in about three minutes, one tomorrow. Entered in the creator's own zone.
  const local = (ms: number) => creator.page.evaluate((t) => {
    const d = new Date(t); d.setSeconds(0, 0);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }, ms);
  const soon = await local(Date.now() + 3 * 60_000);
  const tomorrow = await local(Date.now() + 24 * 3_600_000);
  await addRequestBlock(creator.page, "Booking", "40", async (p) => {
    await p.getByRole("group", { name: "Session length" }).getByRole("button", { name: "30 min" }).click();
    for (const t of [soon, tomorrow]) {
      await p.getByLabel("New time").fill(t);
      await p.getByRole("button", { name: "Add time" }).click();
    }
    await expect(p.getByRole("list", { name: "Times on offer" }).getByRole("listitem")).toHaveCount(2);
  });
  await openPocket(creator.page);

  // The fan books the soon time.
  await fan.page.goto(`/${creator.handle}`);
  await expect(fan.page.getByTestId("ask-block")).toContainText("Book a time");
  await fan.page.getByTestId("ask-block").click();
  const times = fan.page.getByRole("group", { name: "Times" }).getByRole("button");
  await expect(times).toHaveCount(2);
  await times.first().click();
  await fan.page.getByLabel(/Anything to know before/).fill("I'd like help choosing paper for a zine.");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-82-booking-pick.png`, fullPage: true });
  await fan.page.getByRole("button", { name: "Hold 40 CKB and book" }).click();
  await expect(fan.page.getByTestId("ask-thread").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 180_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "held", { timeout: 120_000 });
  await expect(fan.page.getByTestId("ask-slot")).toBeVisible();
  const bookingPath = new URL(fan.page.url()).pathname;

  // The second fan sees only the other time; the booked one is gone. They book tomorrow.
  await second.page.goto(`/${creator.handle}`);
  await second.page.getByTestId("ask-block").click();
  await expect(second.page.getByRole("group", { name: "Times" }).getByRole("button")).toHaveCount(1);
  await second.page.getByRole("group", { name: "Times" }).getByRole("button").first().click();
  await second.page.getByRole("button", { name: "Hold 40 CKB and book" }).click();
  await expect(second.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "held", { timeout: 180_000 });
  const declinedPath = new URL(second.page.url()).pathname;

  // Before the session starts, it can't be marked done.
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);
  await creator.page.goto(bookingPath);
  await expect(creator.page.getByTestId("ask-not-yet")).toBeVisible();
  await expect(creator.page.getByRole("button", { name: "Mark session done and get paid 39.6 CKB" })).toBeDisabled();
  // Once it has started, she marks it done and is paid exactly.
  await expect.poll(async () => Date.now() >= Date.parse(new Date(soon).toISOString()), { timeout: 300_000, intervals: [5000] }).toBe(true);
  await creator.page.reload();
  await creator.page.getByRole("button", { name: "Mark session done and get paid 39.6 CKB" }).click();
  await expect(creator.page.getByTestId("ask-paid").or(creator.page.locator(".alert"))).toBeVisible({ timeout: 300_000 });
  await expect(creator.page.locator(".alert")).toHaveCount(0);
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(3_960_000_000n);
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-83-booking-paid.png`, fullPage: true });

  // Tomorrow's she can't make: she says so and the money goes straight back.
  await creator.page.goto(declinedPath);
  await creator.page.getByRole("button", { name: "Can't do it: return the money" }).click();
  await expect(creator.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "refunded", { timeout: 300_000 });
  await second.page.reload();
  await expect(second.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "refunded", { timeout: 120_000 });
  await expect(second.page.getByRole("heading", { level: 1 })).toContainText("couldn't do it");
  await second.page.screenshot({ path: `e2e-shots/${info.project.name}-84-booking-declined.png`, fullPage: true });
  await stop();
  expect(errors).toEqual([]);
});

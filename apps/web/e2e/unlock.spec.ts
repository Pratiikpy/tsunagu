import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { hubChannel, person, startMining } from "./helpers";

const MARKER = "TSUNAGU-UNLOCK-PLAINTEXT-MARKER";
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function serve(page: Page) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
}

/**
 * Unlock: the creator's browser encrypts a file; the server stores only ciphertext; a fan pays and
 * the file opens in their browser byte for byte. Nobody else can fetch its key or its file.
 */
test("an unlock is encrypted on the device, sold, and opens byte for byte for the payer only", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const plain = Buffer.from(`${MARKER}\n${"sticker sheet layout, batch 3\n".repeat(4000)}`);
  const creator = await person(await browser.newContext(info.project.use), "u", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;

  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Unlock/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  await creator.page.getByLabel("File fans unlock").setInputFiles({ name: "layout-notes.txt", mimeType: "text/plain", buffer: plain });
  await creator.page.getByLabel("Title").fill("Batch 3 layout notes");
  await creator.page.getByLabel("Price (CKB)").fill("3");
  // A cover for the page, blurred on the phone before upload.
  const coverPng = Buffer.from(await creator.page.evaluate(() => {
    const c = document.createElement("canvas"); c.width = 600; c.height = 400;
    const ctx = c.getContext("2d")!; ctx.fillStyle = "#B9A7DC"; ctx.fillRect(0, 0, 600, 400);
    ctx.fillStyle = "#2E2430"; ctx.font = "bold 80px sans-serif"; ctx.fillText("Batch 3", 140, 230);
    return c.toDataURL("image/png").split(",")[1]!;
  }), "base64");
  await creator.page.getByTestId("unlock-cover").locator("input[type=file]").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: coverPng });
  await expect(creator.page.getByTestId("unlock-cover").locator("img")).toBeVisible({ timeout: 30_000 });
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-unlock-block").or(creator.page.locator(".alert"))).toBeVisible({ timeout: 180_000 });
  await expect(creator.page.locator(".alert")).toHaveCount(0);
  await expect(creator.page.getByTestId("home-unlock-block")).toContainText("Live");

  // What the server stored is ciphertext: the plaintext marker appears in no stored file.
  const media = join(process.cwd(), ".media");
  const stored = readdirSync(media, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(media, f.name)));
  expect(stored.length).toBeGreaterThan(0);
  expect(stored.some((b) => b.includes(MARKER))).toBe(false);

  await serve(creator.page);
  const before = BigInt((await hubChannel(creatorChannel))!.remote_balance);

  const fan = await person(await browser.newContext(info.project.use), "v", errors);
  await fan.page.goto(`/${creator.handle}`);
  await expect(fan.page.getByTestId("unlock-block").locator("img.photo")).toBeVisible();
  await fan.page.getByTestId("unlock-block").click();
  await expect(fan.page.getByTestId("unlock-cover-view")).toContainText("Locked");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-46-unlock-cover.png`, fullPage: true });
  // Requests the fan's page waits long on, so a slow open says where the time went.
  const slow: string[] = [];
  fan.page.on("requestfinished", (r) => { const ms = r.timing().responseEnd; if (ms > 1500) slow.push(`${Math.round(ms)} ms ${r.method()} ${new URL(r.url()).pathname}`); });
  await fan.page.getByRole("button", { name: "Unlock for 3 CKB" }).click();
  // Once paid, it opens at once: the audit saw "Opening…" for over 30 s on the first open.
  await expect(fan.page.getByText("Opening…").or(fan.page.getByTestId("unlock-opened")).or(fan.page.locator(".alert"))).toBeVisible({ timeout: 300_000 });
  const openingAt = Date.now();
  await expect(fan.page.getByTestId("unlock-opened").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 120_000 });
  const openMs = Date.now() - openingAt;
  info.annotations.push({ type: "unlock-open-ms", description: `${openMs} ms; slow requests: ${slow.join(" | ") || "none"}` });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  expect(openMs, `opening took ${openMs} ms; slow requests: ${slow.join(" | ")}`).toBeLessThan(5_000);
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-47-unlock-opened.png`, fullPage: true });
  // The opened file is exactly the original.
  const href = (await fan.page.getByTestId("unlock-download").getAttribute("href"))!;
  const opened = await fan.page.evaluate(async (u) => Array.from(new Uint8Array(await (await fetch(u)).arrayBuffer())), href);
  expect(sha(Uint8Array.from(opened))).toBe(sha(plain));
  // The creator received 3 CKB less the 1% fee, exactly.
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - before, { timeout: 120_000 }).toBe(297_000_000n);

  // Reopening later on the same device works without paying again.
  await fan.page.reload();
  await fan.page.getByRole("button", { name: "Open it" }).click();
  await expect(fan.page.getByTestId("unlock-opened")).toBeVisible({ timeout: 10_000 });
  // Without the key remembered on this device, the pocket reads the payment's secret again, quickly too.
  await fan.page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("tsunagu-unlock:")) localStorage.removeItem(k); });
  await fan.page.reload();
  const again = Date.now();
  await fan.page.getByRole("button", { name: "Open it" }).click();
  await expect(fan.page.getByTestId("unlock-opened").or(fan.page.locator(".alert"))).toBeVisible({ timeout: 120_000 });
  await expect(fan.page.locator(".alert")).toHaveCount(0);
  info.annotations.push({ type: "unlock-reopen-from-pocket-ms", description: String(Date.now() - again) });
  expect(Date.now() - again).toBeLessThan(15_000);

  // A stranger gets neither the sealed key nor the file.
  const other = await person(await browser.newContext(info.project.use), "w", errors);
  const blockId = new URL(fan.page.url()).searchParams.get("b")!;
  expect((await other.page.request.get(`/api/unlocks/${blockId}/key`)).status()).toBe(403);
  const assetId = (await (await fan.page.request.get(`/api/unlocks/${blockId}/key`)).json()).assetId as string;
  expect((await other.page.request.get(`/api/unlocks/asset/${assetId}`)).status()).toBe(403);
  // Two buys sent at the same moment are one purchase: both get the same payment to make, never two.
  const buys = await Promise.all([1, 2].map((n) => other.page.request.post(`/api/unlocks/${blockId}/buy`, { headers: { "idempotency-key": `twice-${n}-${Date.now()}` } })));
  expect(buys.map((r) => r.status())).toEqual([200, 200]);
  const ids = await Promise.all(buys.map(async (r) => ((await r.json()) as { id: string }).id));
  expect(ids[0]).toBe(ids[1]);
  await stop();
  expect(errors).toEqual([]);
});

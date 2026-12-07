import { expect, test, type Page } from "@playwright/test";
import { signUp } from "./helpers";

/**
 * The public CKB testnet, as real users: two people fill pockets from their own wallets through
 * Tsunagu's testnet hub (Fiber v0.11.0-rc2 LSP), one treats the other, and money is taken back out
 * to the wallet on chain. Run against the testnet app (testnet/run-testnet-app.sh):
 *   TSUNAGU_TESTNET=1 TSUNAGU_BASE_URL=http://localhost:3100 npx playwright test e2e/testnet.spec.ts --project=phone
 * Truth is read from the hub (HUB_RPC_URL) and the public testnet RPC (CKB_RPC_URL).
 */
const HUB = process.env.HUB_RPC_URL ?? "";
const CKB = process.env.CKB_RPC_URL ?? "";
const TOKEN = process.env.LSP_OPERATOR_TOKEN ?? "";

async function rpc(url: string, method: string, params: unknown[], token?: string): Promise<unknown> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await r.json()) as { result?: unknown; error?: { message: string } };
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}
type Channel = { channel_id: string; state: { state_name: string }; remote_balance: string; channel_outpoint?: string };
const channel = async (id: string) => ((await rpc(HUB, "list_channels", [{ include_closed: true }], TOKEN)) as { channels: Channel[] }).channels.find((c) => c.channel_id === id);

async function fillPocket(page: Page, shot: string) {
  await page.goto("/pocket");
  await page.getByRole("button", { name: "200 CKB", exact: true }).click();
  await page.getByRole("button", { name: "Use a QA test wallet (testnet)" }).click();
  await expect(page.getByTestId("wallet-connected")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Open my pocket" }).click();
  const approve = page.getByRole("button", { name: "Approve in the test wallet" });
  await expect(approve).toBeVisible({ timeout: 300_000 });
  await approve.click();
  const balance = page.getByTestId("balance");
  // Testnet confirmations: blocks come about every 8 seconds.
  await expect(balance).toBeVisible({ timeout: 900_000 });
  await page.screenshot({ path: `e2e-shots/testnet-${shot}.png`, fullPage: true });
  return (await balance.getAttribute("data-channel-id"))!;
}

test("on the public testnet: two wallets fill pockets, one treats the other, and money goes back out", async ({ browser }, info) => {
  test.skip(process.env.TSUNAGU_TESTNET !== "1" || info.project.name !== "phone", "testnet run: TSUNAGU_TESTNET=1");
  test.setTimeout(3_600_000);
  const errors: string[] = [];

  // The creator: fill, add a tip jar, keep the pocket open to receive.
  const creator = await signUp(await browser.newContext(info.project.use), "tc", errors);
  const creatorChannel = await fillPocket(creator.page, "1-creator-pocket");
  expect((await channel(creatorChannel))?.state.state_name).toBe("ChannelReady");
  expect(BigInt((await channel(creatorChannel))!.remote_balance)).toBe(100n * 100_000_000n);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /Tip jar/ }).click();
  await creator.page.getByRole("button", { name: /Save and put it on my page|Save tip jar/ }).click();
  await expect(creator.page).toHaveURL(/\/home$/);
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });

  // The fan: fill from a second wallet, then send a 5 CKB treat with a note.
  const fan = await signUp(await browser.newContext(info.project.use), "tf", errors);
  const fanChannel = await fillPocket(fan.page, "2-fan-pocket");
  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "5 CKB", exact: true }).click();
  await fan.page.getByLabel(/Say something nice/).fill("First treat on the testnet");
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 600_000 });
  await fan.page.screenshot({ path: "e2e-shots/testnet-3-fan-paid.png", fullPage: true });

  // Truth: the creator's side grew by exactly 5 CKB less the 1% fee; the fan's fell by 5 CKB.
  await expect.poll(async () => BigInt((await channel(creatorChannel))!.remote_balance), { timeout: 300_000 }).toBe(100n * 100_000_000n + 495_000_000n);
  expect(BigInt((await channel(fanChannel))!.remote_balance)).toBe(100n * 100_000_000n - 500_000_000n);

  // The fan takes everything out: the channel closes on chain and the money reaches their wallet.
  await fan.page.goto("/pocket/out");
  await fan.page.getByRole("button", { name: "Check my pocket" }).click();
  await expect(fan.page.getByTestId("takeout-amount")).toHaveText("95 CKB", { timeout: 120_000 });
  await fan.page.getByRole("button", { name: "Take out 95 CKB and close my pocket" }).click();
  await expect(fan.page.getByTestId("takeout-done")).toBeVisible({ timeout: 1_200_000 });
  await fan.page.screenshot({ path: "e2e-shots/testnet-4-fan-out.png", fullPage: true });
  await expect.poll(async () => (await channel(fanChannel))?.state.state_name, { timeout: 600_000 }).toBe("Closed");
  const tip = (await rpc(CKB, "get_tip_block_number", [])) as string;
  test.info().annotations.push({ type: "testnet", description: `creator ${creatorChannel} fan ${fanChannel} tip block ${BigInt(tip)}` });
  expect(errors).toEqual([]);
});

test("on the public testnet: a group order fills with three held pockets and settles", async ({ browser }, info) => {
  test.skip(process.env.TSUNAGU_TESTNET !== "1" || info.project.name !== "phone", "testnet run: TSUNAGU_TESTNET=1");
  test.setTimeout(3_600_000);
  const errors: string[] = [];
  const creator = await signUp(await browser.newContext(info.project.use), "tg", errors);
  const creatorChannel = await fillPocket(creator.page, "5-order-creator");
  await creator.page.goto("/home/orders/new");
  await creator.page.getByLabel("What are you ordering?").fill("Washi tape set, testnet batch");
  await creator.page.getByLabel("Price per person (CKB)").fill("20");
  await creator.page.getByLabel("People needed").fill("3");
  await creator.page.getByRole("button", { name: "3 days", exact: true }).click();
  await creator.page.getByRole("button", { name: "Publish group order" }).click();
  await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  await creator.page.getByRole("link", { name: "Go to my order" }).click();
  await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}$/);
  const id = creator.page.url().split("/").pop() as string;
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 300_000 });
  const before = BigInt((await channel(creatorChannel))!.remote_balance);

  const fans = [];
  for (const label of ["th", "ti", "tj"]) {
    const fan = await signUp(await browser.newContext(info.project.use), label, errors);
    fans.push({ ...fan, channel: await fillPocket(fan.page, `6-${label}`) });
  }
  const fanBefore = await Promise.all(fans.map(async (f) => BigInt((await channel(f.channel))!.remote_balance)));
  for (const f of fans) {
    await f.page.goto(`/${creator.handle}/order/${id}`);
    await f.page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
    await expect(f.page.getByTestId("order-held")).toBeVisible({ timeout: 600_000 });
  }
  await fans[2]!.page.screenshot({ path: "e2e-shots/testnet-7-held.png", fullPage: true });
  // Held means held: nothing has reached the creator.
  expect(BigInt((await channel(creatorChannel))!.remote_balance)).toBe(before);

  await creator.page.goto(`/home/orders/${id}`);
  await expect(creator.page.getByTestId("order-filled")).toBeVisible({ timeout: 120_000 });
  await creator.page.getByRole("button", { name: "Confirm and charge everyone" }).click();
  await expect(creator.page.getByTestId("order-done")).toBeVisible({ timeout: 600_000 });
  await creator.page.screenshot({ path: "e2e-shots/testnet-8-order-done.png", fullPage: true });
  await expect.poll(async () => BigInt((await channel(creatorChannel))!.remote_balance) - before, { timeout: 300_000 }).toBe(3n * 1_980_000_000n);
  for (const f of fans) {
    await f.page.goto("/pocket");
    await f.page.getByRole("button", { name: "Open my pocket" }).click();
    await expect(f.page.getByTestId("balance")).toBeVisible({ timeout: 300_000 });
  }
  for (const [i, f] of fans.entries()) {
    await expect.poll(async () => (fanBefore[i] as bigint) - BigInt((await channel(f.channel))!.remote_balance), { timeout: 300_000 }).toBe(2_000_000_000n);
  }
  test.info().annotations.push({ type: "testnet-order", description: `creator ${creatorChannel} fans ${fans.map((f) => f.channel).join(" ")}` });
  expect(errors).toEqual([]);
});

test("on the public testnet: an encrypted unlock is sold and a commission is delivered and opened", async ({ browser }, info) => {
  test.skip(process.env.TSUNAGU_TESTNET !== "1" || info.project.name !== "phone", "testnet run: TSUNAGU_TESTNET=1");
  test.setTimeout(3_600_000);
  const errors: string[] = [];
  const creator = await signUp(await browser.newContext(info.project.use), "tu", errors);
  const creatorChannel = await fillPocket(creator.page, "9-unlock-creator");

  // An unlock (its key sealed by her open pocket) and a commission block.
  const notes = Buffer.from(`TESTNET-UNLOCK\n${"zine layout notes\n".repeat(2000)}`);
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /^Unlock/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  await creator.page.getByLabel("File fans unlock").setInputFiles({ name: "zine-notes.txt", mimeType: "text/plain", buffer: notes });
  await creator.page.getByLabel("Title").fill("Zine layout notes");
  await creator.page.getByLabel("Price (CKB)").fill("3");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-unlock-block")).toContainText("Live", { timeout: 300_000 });
  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /Reply or refund/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  await creator.page.getByRole("group", { name: "What fans ask for" }).getByRole("button", { name: "Commission" }).click();
  await creator.page.getByLabel("Price per commission (CKB)").fill("10");
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-ask-block")).toContainText("Live");
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 300_000 });
  const before = BigInt((await channel(creatorChannel))!.remote_balance);

  const fan = await signUp(await browser.newContext(info.project.use), "tv", errors);
  await fillPocket(fan.page, "10-unlock-fan");
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByTestId("unlock-block").click();
  await fan.page.getByRole("button", { name: "Unlock for 3 CKB" }).click();
  await expect(fan.page.getByTestId("unlock-opened")).toBeVisible({ timeout: 600_000 });
  const href = (await fan.page.getByTestId("unlock-download").getAttribute("href"))!;
  const opened = await fan.page.evaluate(async (u) => new Uint8Array(await (await fetch(u)).arrayBuffer()).length, href);
  expect(opened).toBe(notes.length);
  await expect.poll(async () => BigInt((await channel(creatorChannel))!.remote_balance) - before, { timeout: 300_000 }).toBe(297_000_000n);

  // The commission: held, delivered with a file, paid on delivery, opened by the fan.
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByTestId("ask-block").click();
  await fan.page.getByLabel("Describe what you'd like").fill("A small cover illustration for my zine, please.");
  await fan.page.getByRole("button", { name: "Hold 10 CKB and request" }).click();
  await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "held", { timeout: 600_000 });
  const askPath = new URL(fan.page.url()).pathname;
  const piece = Buffer.from(Array.from({ length: 50_000 }, (_, i) => (i * 7 + 3) % 256));
  await creator.page.goto(askPath);
  await creator.page.getByLabel("Your piece", { exact: true }).setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: piece });
  await creator.page.getByLabel("A message with your piece").fill("Here's your cover. Enjoy!");
  await creator.page.getByRole("button", { name: "Deliver and get paid 9.9 CKB" }).click();
  await expect(creator.page.getByTestId("ask-paid")).toBeVisible({ timeout: 600_000 });
  await expect.poll(async () => BigInt((await channel(creatorChannel))!.remote_balance) - before, { timeout: 300_000 }).toBe(297_000_000n + 990_000_000n);
  await fan.page.reload();
  await fan.page.getByRole("button", { name: "Open your piece" }).click();
  await expect(fan.page.getByTestId("ask-download")).toBeVisible({ timeout: 300_000 });
  const gotPiece = await fan.page.evaluate(async () => {
    const a = document.querySelector('[data-testid="ask-download"]') as HTMLAnchorElement;
    return Array.from(new Uint8Array(await (await fetch(a.href)).arrayBuffer()).slice(0, 16));
  });
  expect(gotPiece).toEqual(Array.from(piece.subarray(0, 16)));
  await fan.page.screenshot({ path: "e2e-shots/testnet-11-commission-opened.png", fullPage: true });
  test.info().annotations.push({ type: "testnet-unlock", description: `creator ${creatorChannel}` });
  expect(errors).toEqual([]);
});

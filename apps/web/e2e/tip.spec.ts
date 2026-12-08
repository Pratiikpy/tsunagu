import { expect, test } from "@playwright/test";
import { addTipJar, env, hubChannel, person, rpc, startMining, onTestnet } from "./helpers";

/** Phase 2 exit, on the dev chain: a stranger tips a creator; both sides see Paid; a public receipt exists. */
test("a stranger tips a creator; both see Paid; the receipt is public; the hub agrees", async ({ browser }, info) => {
  test.skip(onTestnet, "Dev chain only: checks take-out against the dev funder wallet; the testnet journey covers treats and take-out");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stopMining = startMining();
  const creatorCtx = await browser.newContext(info.project.use);
  const fanCtx = await browser.newContext(info.project.use);
  const creator = await person(creatorCtx, "c", errors);
  await addTipJar(creator.page);
  const fan = await person(fanCtx, "f", errors);
  const creatorChannel = (await creator.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const fanChannel = (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const creatorBefore = BigInt((await hubChannel(creatorChannel))!.remote_balance);
  const fanBefore = BigInt((await hubChannel(fanChannel))!.remote_balance);

  // Before any payment: the wall is empty, junk input is ignored, unknown names are 404.
  await fan.page.goto(`/${creator.handle}/wall?before=not-a-date`);
  await expect(fan.page.getByText(/No notes yet/)).toBeVisible();
  for (const bad of ["/nobody_here_xyz", "/nobody_here_xyz/treat", "/nobody_here_xyz/wall", "/r/doesnotexist"]) {
    expect((await fanCtx.request.get(bad)).status(), bad).toBe(404);
  }

  // The fan opens the creator's public link and sends 5 CKB with a note.
  await fan.page.goto(`/${creator.handle}`);
  await expect(fan.page.getByRole("heading", { name: `tsunagu/${creator.handle}` })).toBeVisible();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-6-page.png`, fullPage: true });
  await fan.page.getByRole("link", { name: /Send .* a treat/ }).click();
  await fan.page.getByRole("button", { name: "5 CKB", exact: true }).click();
  await expect(fan.page.getByText("4.95 CKB")).toBeVisible();
  await fan.page.getByLabel("Say something nice (optional)").fill("Thank you for the comic! 🌸");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-6b-treat.png`, fullPage: true });
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-7-tip-paid.png`, fullPage: true });

  // The receipt is public: open it without signing in.
  await fan.page.getByRole("link", { name: "See the receipt" }).click();
  await expect(fan.page.getByTestId("receipt-amount")).toHaveText("4.95 CKB");
  // What it was worth when paid, in the reader's own money, from the rate stored with the payment.
  await expect(fan.page.getByTestId("receipt-local")).toContainText(/Worth .*\d/);
  const receiptUrl = fan.page.url();
  const stranger = await browser.newContext(info.project.use);
  const anon = await stranger.newPage();
  await anon.goto(receiptUrl);
  await expect(anon.getByText("Thank you for the comic! 🌸")).toBeVisible();
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-8-receipt.png`, fullPage: true });
  // The note is on the creator's public wall.
  await anon.goto(`/${creator.handle}`);
  await expect(anon.getByTestId("wall-latest")).toContainText("Thank you for the comic! 🌸");
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-9-page-with-wall.png`, fullPage: true });
  await anon.getByRole("link", { name: "See all 1" }).click();
  await expect(anon.getByRole("list", { name: "Supporter notes" })).toContainText("Thank you for the comic! 🌸");
  await expect(anon.getByRole("list", { name: "Supporter notes" })).toContainText("5 CKB");
  // The creator's records: one CSV row for the treat, worth something in USD at the time.
  const csv = await (await creator.page.request.get("/api/money/export")).text();
  const lines = csv.trim().split("\r\n");
  // Dates are in the creator's saved zone, named in the header (QA area F, finding 4).
  expect(lines[0]).toMatch(/^"Date \([A-Za-z_/+-]+\)","Direction","What","With","Amount"/);
  expect(lines).toHaveLength(2);
  // Worth has two decimals, or three significant digits under a cent (QA area F, E6).
  expect(lines[1]).toMatch(/"Received","Treat","[^"]+","5","0\.05","4\.95","\d+\.\d+","Paid","http[^"]+\/r\/[^"]+","0x[0-9a-f]{64}","CKB"/);
  expect((await creator.page.request.get("/api/money/export?currency=xyz")).status()).toBe(400);
  const money = await creatorCtx.newPage();
  await money.goto("/money");
  await expect(money.getByTestId("money-export")).toBeVisible();
  await money.close();
  // Supporter levels come from public totals: one 5 CKB note makes a Friend, top of the list.
  await expect(anon.getByTestId("top-supporters")).toContainText("Friend");
  await expect(anon.getByTestId("top-supporters")).toContainText("1 note · 5 CKB");
  await expect(anon.getByRole("list", { name: "Supporter notes" }).locator(".level-friend")).toHaveCount(1);
  await anon.screenshot({ path: `e2e-shots/${info.project.name}-10-wall.png`, fullPage: true });
  // Visitors get no reply box; the creator answers the note on their own wall.
  await expect(anon.getByRole("button", { name: /Reply to/ })).toHaveCount(0);
  const wall = await creatorCtx.newPage();
  await wall.goto(`/${creator.handle}/wall`);
  await wall.getByRole("button", { name: `Reply to ${fan.handle}` }).click();
  const replyField = wall.getByLabel(`Your reply to ${fan.handle}`);
  const noteId = ((await replyField.getAttribute("aria-describedby")) ?? "").replace("reply-count-", "");
  expect(noteId).toMatch(/^[0-9a-f-]{36}$/);
  await replyField.fill("Thank you so much! 🌸");
  await wall.getByRole("button", { name: "Post reply" }).click();
  await expect(wall.getByTestId("wall-reply")).toContainText("Thank you so much! 🌸");
  await wall.screenshot({ path: `e2e-shots/${info.project.name}-10b-wall-reply.png`, fullPage: true });
  await wall.close();
  await anon.reload();
  await expect(anon.getByTestId("wall-reply")).toContainText("Thank you so much! 🌸");
  await anon.goto(receiptUrl);
  await expect(anon.getByTestId("receipt-reply")).toContainText("Thank you so much! 🌸");
  // Nobody else can reply: the fan (who paid) and a stranger both get a 404; overlong replies are refused.
  const replyApi = (id: string) => `/api/messages/${id}/reply`;
  expect((await fanCtx.request.put(replyApi(noteId), { data: { reply: "hijack" } })).status()).toBe(404);
  expect((await stranger.request.put(replyApi(noteId), { data: { reply: "hijack" } })).status()).toBe(401);
  expect((await creatorCtx.request.put(replyApi(noteId), { data: { reply: "x".repeat(281) } })).status()).toBe(400);
  expect((await creatorCtx.request.put(replyApi(noteId), { data: { reply: "   " } })).status()).toBe(400);
  expect((await creatorCtx.request.put(replyApi("not-an-id"), { data: { reply: "hi" } })).status()).toBe(404);
  await anon.goto(`/${creator.handle}`);
  // The same public pages on a desktop screen.
  await anon.setViewportSize({ width: 1280, height: 800 });
  await anon.screenshot({ path: "e2e-shots/desktop-9-page-with-wall.png" });
  await anon.goto(receiptUrl);
  await anon.screenshot({ path: "e2e-shots/desktop-8-receipt.png" });

  // Source of truth: the hub's channel records. Fan −5 CKB, creator +4.95 CKB (1% fee to the hub).
  await expect.poll(async () => BigInt((await hubChannel(creatorChannel))!.remote_balance) - creatorBefore, { timeout: 60_000 }).toBe(495_000_000n);
  await expect.poll(async () => fanBefore - BigInt((await hubChannel(fanChannel))!.remote_balance), { timeout: 60_000 }).toBe(500_000_000n);
  // The creator's own screen shows the money.
  await expect(creator.page.getByTestId("balance")).toContainText("404.95 CKB", { timeout: 30_000 });
  // Both pockets list the payment in their activity.
  await creator.page.reload();
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByRole("region", { name: "Recent activity" })).toContainText(`Treat from ${fan.handle}`, { timeout: 120_000 });
  await expect(creator.page.getByRole("region", { name: "Recent activity" })).toContainText("+4.95 CKB");
  await creator.page.screenshot({ path: `e2e-shots/${info.project.name}-11-creator-pocket.png`, fullPage: true });

  // The fan takes everything out: the pocket closes cooperatively with the hub.
  await fan.page.goto("/pocket/out");
  await fan.page.getByRole("button", { name: "Check my pocket" }).click();
  await expect(fan.page.getByTestId("takeout-amount")).toHaveText("395 CKB", { timeout: 60_000 });
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-12-take-out.png`, fullPage: true });
  // Source of truth for where the money lands: the chain, at the fan's own (dev) wallet address.
  const { walletLockScript } = (await (await fanCtx.request.get("/api/dev/funding")).json()) as { walletLockScript: unknown };
  const capacityAtExit = async () => BigInt(((await rpc(env.CKB_RPC_URL!, "get_cells_capacity", [{ script: walletLockScript, script_type: "lock" }])) as { capacity: string }).capacity);
  const exitBefore = await capacityAtExit();
  await fan.page.getByRole("button", { name: "Take out 395 CKB and close my pocket" }).click();
  await expect(fan.page.getByTestId("takeout-done")).toBeVisible({ timeout: 320_000 });
  // The whole 395 CKB arrives on chain, less this side's tiny close fee (under 0.001 CKB).
  await expect.poll(async () => (await capacityAtExit()) - exitBefore, { timeout: 120_000 }).toBeGreaterThan(39_500_000_000n - 100_000n);
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-13-taken-out.png`, fullPage: true });
  const closed = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as { channels: Array<{ channel_id: string; state: { state_name: string } }> };
  expect(closed.channels.find((c) => c.channel_id === fanChannel)?.state.state_name).toBe("Closed");
  // Back on the pocket screen, the closed pocket says so and offers a new one.
  await fan.page.goto("/pocket");
  await fan.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(fan.page.getByTestId("pocket-closed")).toBeVisible({ timeout: 60_000 });
  await expect(fan.page.getByRole("button", { name: "Set up a new pocket" })).toBeVisible();

  await stopMining();
  expect(errors).toEqual([]);
});

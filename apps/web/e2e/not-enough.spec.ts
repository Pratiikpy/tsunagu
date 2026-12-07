import { expect, test } from "@playwright/test";
import pg from "pg";
import { addTipJar, env, hubChannel, person, startMining } from "./helpers";

/** Shared state "not enough": a treat bigger than the pocket says how much is missing and sends nothing. */
test("a treat bigger than the pocket asks for more money and sends nothing", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "ne", errors);
  await addTipJar(creator.page, async (page) => {
    await page.getByLabel("Amount 1").fill("1000");
    for (const n of [2, 3, 4]) await page.getByLabel(`Amount ${n}`).fill("");
  });
  const fan = await person(await browser.newContext(info.project.use), "nf", errors);
  const fanChannel = (await fan.page.getByTestId("balance").getAttribute("data-channel-id"))!;
  const before = BigInt((await hubChannel(fanChannel))!.remote_balance);

  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "1,000 CKB", exact: true }).click();
  await fan.page.getByRole("button", { name: "Send 1,000 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-not-enough")).toBeVisible({ timeout: 120_000 });
  await expect(fan.page.getByRole("heading", { name: "You need 600 CKB more" })).toBeVisible();
  await expect(fan.page.getByText("Your pocket has 400 CKB ready to spend. Nothing was sent.")).toBeVisible();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-not-enough.png`, fullPage: true });
  await expect(fan.page.getByRole("link", { name: "Add money to my pocket" })).toHaveAttribute("href", "/pocket/add");
  await fan.page.getByRole("button", { name: "Choose a smaller treat" }).click();
  await expect(fan.page.getByRole("button", { name: "Send 1,000 CKB treat" })).toBeVisible();

  // More than the creator's pocket can take in one payment: refused before anything is charged,
  // with the limit named (a new pocket receives what the hub put on its side: ~400 CKB dev, ~200 testnet).
  const { blocks } = (await (await creator.page.request.get("/api/blocks")).json()) as { blocks: Array<{ id: string }> };
  const big = await fan.page.request.post("/api/payment-requests", {
    headers: { "idempotency-key": `big-${Date.now()}` },
    data: { handle: creator.handle, blockId: blocks[0]?.id, price: "100000000000" },
  });
  expect(big.status()).toBe(409);
  expect(((await big.json()) as { error: string }).error).toMatch(/the most this pocket can take at once is [\d,.]+ CKB\. Choose a smaller amount; nothing was taken\./);

  // Source of truth: the hub still holds the fan's whole balance, and no request was made.
  expect(BigInt((await hubChannel(fanChannel))!.remote_balance)).toBe(before);
  const csv = await (await creator.page.request.get("/api/money/export")).text();
  expect(csv.trim().split("\r\n")).toHaveLength(1);
  // Two payments asked for at the same moment that only fit one at a time: one is promised the
  // room, the other is refused (each alone would fit). Nothing is charged either way.
  const limitCkb = Number((((await big.json()) as { error: string }).error.match(/at once is ([\d,.]+) CKB/)![1]!).replaceAll(",", ""));
  const share = BigInt(Math.floor(limitCkb * 0.6)) * 100_000_000n;
  const both = await Promise.all([1, 2].map((n) => fan.page.request.post("/api/payment-requests", {
    headers: { "idempotency-key": `race-${n}-${Date.now()}` }, data: { handle: creator.handle, blockId: blocks[0]?.id, price: share.toString() },
  })));
  expect(both.map((r) => r.status()).sort()).toEqual([200, 409]);

  // The promised payment keeps its room for as long as it can be paid (an hour), not only for its
  // first minutes; and once the fan has sent it and it waits at the hub for the creator, it still
  // counts until it arrives. Only an expired request frees the room.
  const won = (await both.find((r) => r.status() === 200)!.json()) as { id: string };
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const ask = (n: string) => fan.page.request.post("/api/payment-requests", { headers: { "idempotency-key": `room-${n}-${Date.now()}` }, data: { handle: creator.handle, blockId: blocks[0]?.id, price: share.toString() } });
  await db.query("update payment_requests set created_at = now() - interval '30 minutes' where id = $1", [won.id]);
  expect((await ask("old-open")).status()).toBe(409);
  await db.query("update payment_requests set status = 'waiting' where id = $1", [won.id]);
  expect((await ask("waiting")).status()).toBe(409);
  await db.query("update payment_requests set status = 'expired', expires_at = now() where id = $1", [won.id]);
  expect((await ask("freed")).status()).toBe(200);
  await db.end();
  await stop();
  expect(errors).toEqual([]);
});

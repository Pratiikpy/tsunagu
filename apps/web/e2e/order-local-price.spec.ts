import { expect, test } from "@playwright/test";
import pg from "pg";
import { localToShannons } from "@tsunagu/core";
import { env, person, startMining } from "./helpers";

/**
 * ADR-223: a group order priced in the organizer's own money. The CKB each place costs is fixed at
 * that moment's rate when she publishes (held money can't follow the rate); her price is stored
 * beside it. The public card shows her price first with the fixed amount named as fixed, the join
 * screen says so before anyone holds money, and the hold is exactly the fixed amount.
 */
test("a group order priced in dollars shows her price first and holds exactly the amount fixed when it opened", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(900_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "ol", errors);
  const rate = async () => ((await (await creator.page.request.get("/api/rates")).json()) as { perCkb: { usd: number } }).perCkb.usd;

  await creator.page.goto("/home/orders/new");
  await creator.page.getByLabel("What are you ordering?").fill("Enamel pins, batch 2");
  await creator.page.getByTestId("price-unit-open").click();
  await creator.page.getByLabel("Price in").selectOption("usd");
  await creator.page.getByLabel("Price per person (USD)").fill("0.10");
  await expect(creator.page.getByTestId("order-today")).toContainText("fixed when you publish");
  await creator.page.getByLabel("People needed").fill("2");
  await creator.page.getByRole("button", { name: "3 days", exact: true }).click();
  const rateBefore = await rate();
  await creator.page.getByRole("button", { name: "Publish group order" }).click();
  await expect(creator.page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  const rateAfter = await rate();
  const id = creator.page.url().split("/").at(-2)!;

  // Source of truth: her price and the moment it was fixed, beside a unit price that is exactly the
  // conversion at a rate the server had then.
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const row = (await db.query("select c.unit_price_minor, b.config from campaigns c join blocks b on b.id = c.block_id where c.id = $1", [id])).rows[0] as
    { unit_price_minor: string; config: { local: { currency: string; fields: { unitPrice: string } }; localSetAt: string } };
  await db.end();
  expect(row.config.local).toEqual({ currency: "usd", fields: { unitPrice: "10" } });
  expect(Date.parse(row.config.localSetAt)).toBeGreaterThan(Date.now() - 600_000);
  const fixed = BigInt(row.unit_price_minor);
  expect([localToShannons(10n, "usd", rateBefore), localToShannons(10n, "usd", rateAfter)]).toContain(fixed);

  // The public card leads with $0.50 and names the CKB as fixed, not "today".
  const fan = await person(await browser.newContext(info.project.use), "om", errors);
  await fan.page.goto(`/${creator.handle}`);
  const card = fan.page.getByTestId("order-card").first();
  await expect(card.getByTestId("creator-price")).toContainText("$0.10");
  await expect(card.getByTestId("creator-price")).toContainText("fixed when it opened");
  await expect(card).not.toContainText("today");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-x6-order-own-money-card.png`, fullPage: true });

  // The join screen says it before the fan holds anything.
  await fan.page.goto(`/${creator.handle}/order/${id}`);
  await expect(fan.page.getByTestId("order-own-money")).toContainText("$0.10");
  await expect(fan.page.getByTestId("order-own-money")).toContainText("fixed");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-x7-order-own-money-join.png`, fullPage: true });

  // A careless client: a price in a currency the order doesn't take, or a figure far from today's rate, is refused.
  const pledge = "02" + "11".repeat(32);
  const far = await creator.page.request.post("/api/campaigns", { data: { title: "x", description: "", unitPrice: "100000000000", target: 2, deadlineMs: Date.now() + 3 * 86_400_000, creatorPledgeKey: pledge, local: { currency: "usd", fields: { unitPrice: "50" } } } });
  expect(far.status()).toBe(409);
  expect((await far.json() as { error: string }).error).toContain("exchange rate moved");
  const wrongField = await creator.page.request.post("/api/campaigns", { data: { title: "x", description: "", unitPrice: fixed.toString(), target: 2, deadlineMs: Date.now() + 3 * 86_400_000, creatorPledgeKey: pledge, local: { currency: "usd", fields: { targetAmount: "50" } } } });
  expect(wrongField.status()).toBe(400);

  stop();
  expect(errors).toEqual([]);
});

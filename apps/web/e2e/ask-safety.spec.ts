import { expect, test } from "@playwright/test";
import pg from "pg";
import { env, person, startMining } from "./helpers";

/**
 * Request safety (ADR-226): an answered asker says it was helpful and the creator's request page
 * shows the count; the creator blocks an asker, who is then told plainly and can't hold money for a
 * new request (form and API); unblocking lets them ask again. Blocking never keeps anyone's money.
 */
test("an asker rates a reply; a blocked asker can't ask again until unblocked", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "sa", errors);

  await creator.page.goto("/home/add");
  await creator.page.getByRole("button", { name: /Reply or refund/ }).click();
  await expect(creator.page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 120_000 });
  const editor = creator.page.url();
  await creator.page.getByLabel("Price per question (CKB)").fill("2");
  await creator.page.getByRole("group", { name: "Days to answer" }).getByRole("button", { name: "3 days" }).click();
  await creator.page.getByRole("button", { name: "Save and put it on my page" }).click();
  await expect(creator.page.getByTestId("home-ask-block")).toContainText("Live");
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });

  const fan = await person(await browser.newContext(info.project.use), "sb", errors);
  await fan.page.goto(`/${creator.handle}`);
  await fan.page.getByTestId("ask-block").click();
  await expect(fan.page).toHaveURL(/\/ask\?b=/);
  const askPage = fan.page.url();
  await fan.page.getByLabel("Your question").fill("Do you ship stickers abroad?");
  await fan.page.getByRole("button", { name: "Hold 2 CKB and ask" }).click();
  await expect(fan.page.getByTestId("ask-thread")).toBeVisible({ timeout: 180_000 });
  const askUrl = new URL(fan.page.url()).pathname;

  await creator.page.goto(askUrl);
  await creator.page.getByLabel("Your answer").fill("Yes, worldwide by tracked post, about a week.");
  await creator.page.getByRole("button", { name: /Send answer and get paid/ }).click();
  await expect(creator.page.getByTestId("ask-paid")).toBeVisible({ timeout: 300_000 });

  // The asker says it was helpful; the request page shows the count to everyone.
  await fan.page.reload();
  await expect(fan.page.getByTestId("ask-thread")).toHaveAttribute("data-state", "answered");
  await fan.page.getByTestId("ask-helpful").click();
  await expect(fan.page.getByTestId("ask-feedback")).toHaveAttribute("data-said", "helpful");
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-x13-ask-feedback.png`, fullPage: true });
  const stranger = await (await browser.newContext(info.project.use)).newPage();
  await stranger.goto(askPage);
  await expect(stranger.getByTestId("ask-feedback-tally")).toContainText("1 of 1 person");
  // Only the asker may rate, and only a delivered request.
  expect((await creator.page.request.post(`/api/asks/${askUrl.split("/").pop()}/feedback`, { data: { helpful: false } })).status()).toBe(404);

  // The creator blocks the asker: they're told plainly and can't hold money for a new request.
  await creator.page.goto(askUrl);
  await creator.page.getByTestId("ask-block").click();
  await expect(creator.page.getByTestId("ask-blocked")).toBeVisible();
  await fan.page.goto(askPage);
  await expect(fan.page.getByTestId("ask-blocked-notice")).toBeVisible();
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-x14-ask-blocked.png`, fullPage: true });
  const blockId = new URL(askPage).searchParams.get("b");
  const refused = await fan.page.request.post("/api/asks", { data: { handle: creator.handle, blockId, question: "Another one?" } });
  expect(refused.status()).toBe(403);
  expect((await refused.json() as { error: string }).error).toContain("isn't taking requests from you");
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const held = (await db.query("select count(*)::int as n from asks a join users u on u.id = a.payer_user_id where u.handle = $1", [fan.handle])).rows[0] as { n: number };
  await db.end();
  expect(held.n).toBe(1);

  // Unblocking from the request block's editor lets them ask again.
  await creator.page.goto(editor);
  await expect(creator.page.getByTestId("blocked-asker")).toHaveCount(1);
  await creator.page.getByTestId("unblock-asker").click();
  await expect(creator.page.getByTestId("blocked-askers")).toHaveCount(0);
  await fan.page.goto(askPage);
  await expect(fan.page.getByTestId("ask-blocked-notice")).toHaveCount(0);
  await expect(fan.page.getByLabel("Your question")).toBeVisible();

  await stop();
  expect(errors).toEqual([]);
});

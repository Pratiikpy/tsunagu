import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { env, onTestnet, signUp } from "./helpers";

/** One row of a creator's block, read from the database: what was actually stored. */
async function stored(id: string): Promise<{ title: string; status: string; config: Record<string, unknown> }> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try {
    return (await db.query("select title, status::text as status, config from blocks where id = $1", [id])).rows[0];
  } finally {
    await db.end();
  }
}

/** Adds a block from the add screen and returns its id, with its editor open. */
async function addBlock(page: Page, kind: RegExp): Promise<string> {
  await page.goto("/home/add");
  await page.getByRole("button", { name: kind }).click();
  await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  return page.url().split("/").pop() as string;
}

const UNREACHABLE = /couldn't be reached/;

/** The screen as it is, on a phone (390 × 844) and a desktop (1440 × 900), for a person to look at. */
async function shoot(page: Page, name: string): Promise<void> {
  const was = page.viewportSize();
  for (const [w, h] of [[390, 844], [1440, 900]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.screenshot({ path: `e2e-shots/bs-${name}-${w}.png`, fullPage: true });
  }
  if (was) await page.setViewportSize(was);
}

/**
 * QA area B, findings 1, 4, 5, 6, 7, 8, 9, 11, 12: what a creator sees when a save can't happen,
 * when another tab saved first, before a block is removed, and on the screens that told her untrue
 * things. Every check reads the database or the served page, not only the screen.
 */
test("failed saves say why and keep what was typed; a stale tab can't undo a newer save; removing asks first", async ({ browser }, info) => {
  test.skip(onTestnet, "No chain involved; one run on the dev chain covers it");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(300_000);
  const errors: string[] = [];
  const context = await browser.newContext(info.project.use);
  const { page, handle } = await signUp(context, "bs", errors);

  // 1. A tip jar's Save with no connection: a sentence, and the typed title stays.
  const tip = await addBlock(page, /Tip jar/);
  await page.getByLabel("Block title").fill("Typed while offline");
  await context.setOffline(true);
  await page.getByRole("button", { name: /Save and put it on my page/ }).click();
  await expect(page.locator(".alert")).toContainText(UNREACHABLE);
  await expect(page.getByLabel("Block title")).toHaveValue("Typed while offline");
  await shoot(page, "tip-offline");
  await context.setOffline(false);
  await page.getByRole("button", { name: /Save and put it on my page/ }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
  expect((await stored(tip)).title).toBe("Typed while offline");

  // 1. "Add a block" with no connection says so too.
  await page.goto("/home/add");
  await context.setOffline(true);
  await page.getByRole("button", { name: /Membership/ }).click();
  await expect(page.locator(".alert")).toContainText(UNREACHABLE);
  await shoot(page, "add-offline");
  await context.setOffline(false);

  // 4. Two tabs on the same tip jar: tab A saves a title; tab B, opened earlier, saves its note.
  // B is refused with the reason, keeps what was typed, and A's title stays.
  const tabB = await context.newPage();
  tabB.on("pageerror", (e) => errors.push(`tabB: ${e.message}`));
  await tabB.goto(`/home/blocks/${tip}`);
  await page.goto(`/home/blocks/${tip}`);
  await page.getByLabel("Block title").fill("Title from tab A");
  await page.getByRole("button", { name: /Save tip jar/ }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
  await tabB.getByLabel("Thank-you note").fill("Note from tab B");
  await tabB.getByRole("button", { name: /Save tip jar/ }).click();
  await expect(tabB.locator(".alert")).toContainText(/changed in another tab or on another device/);
  await expect(tabB.getByLabel("Thank-you note")).toHaveValue("Note from tab B");
  const afterConflict = await stored(tip);
  expect(afterConflict.title).toBe("Title from tab A");
  expect(afterConflict.config.thankYou).not.toBe("Note from tab B");
  await shoot(tabB, "conflict");
  // After a reload tab B saves normally.
  await tabB.reload();
  await tabB.getByLabel("Thank-you note").fill("Note from tab B");
  await tabB.getByRole("button", { name: /Save tip jar/ }).click();
  await expect(tabB).toHaveURL(/\/home$/, { timeout: 30_000 });
  const merged = await stored(tip);
  expect([merged.title, merged.config.thankYou]).toEqual(["Title from tab A", "Note from tab B"]);

  // A second block, with tab B's list showing both.
  const club = await addBlock(page, /Membership/);
  await page.getByRole("button", { name: /Save and put it on my page/ }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
  await tabB.goto("/home");
  await expect(tabB.getByTestId("builder-row")).toHaveCount(2);

  // 5. Remove asks first; "Keep it" keeps the block live, "Yes, remove it" removes it.
  await page.goto(`/home/blocks/${club}`);
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByTestId("confirm-remove")).toContainText(/Remove “.*” from your page\?/);
  await shoot(page, "confirm-remove");
  await page.screenshot({ path: `e2e-shots/${info.project.name}-bs-confirm-remove.png`, fullPage: true });
  expect((await stored(club)).status).toBe("live");
  await page.getByRole("button", { name: "Keep it" }).click();
  await expect(page.getByTestId("confirm-remove")).toHaveCount(0);
  expect((await stored(club)).status).toBe("live");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Yes, remove it" }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
  expect((await stored(club)).status).toBe("archived");

  // 4. Tab B, still showing the club, moves a block: it says what happened and shows the page as it is now.
  await tabB.getByRole("button", { name: /^Move .* down$/ }).first().click();
  await expect(tabB.locator(".alert")).toContainText(/changed in another tab or on another device/);
  await expect(tabB.getByTestId("builder-row")).toHaveCount(1);
  await tabB.close();

  // 6. A file that isn't a picture, and a broken picture, say exactly that.
  const shop = await addBlock(page, /^Shop item/);
  const picker = page.getByTestId("shop-photo").locator("input[type=file]");
  await picker.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("just words") });
  await expect(page.getByTestId("shop-photo").getByRole("alert")).toHaveText(/isn't a picture Tsunagu can read/);
  await picker.setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("not really a png at all") });
  await expect(page.getByTestId("shop-photo").getByRole("alert")).toHaveText(/isn't a picture Tsunagu can read/);
  await expect(page.getByText(/passkey/)).toHaveCount(0);
  await shoot(page, "not-a-picture");

  // 12. The stock line follows the stock typed beside it.
  await page.getByLabel("Item name").fill("Washi tape");
  await page.getByRole("checkbox", { name: /Limited stock/ }).check();
  await page.getByLabel("In stock").fill("5");
  await expect(page.getByText(/10 left/)).toHaveCount(0);
  await page.getByRole("button", { name: /Save and put it on my page/ }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });

  // 7. The embed code sizes the frame to the card: nothing is cut at 360 wide.
  await page.goto(`/home/blocks/${shop}`);
  await page.getByText("Embed on your website").click();
  const code = await page.getByLabel("Embed code").inputValue();
  expect(code).toContain('height="230"');
  const card = await context.newPage();
  await card.setViewportSize({ width: 360, height: 230 });
  await card.goto(new URL(code.match(/src="([^"]+)"/)![1]!).pathname);
  const button = await card.getByRole("link", { name: /Buy on Tsunagu/ }).boundingBox();
  expect(button!.y + button!.height).toBeLessThanOrEqual(230);
  await card.close();

  // 9. With no tip jar on the page, the wall doesn't offer a treat that leads nowhere.
  await page.goto(`/home/blocks/${tip}`);
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Yes, remove it" }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
  await page.goto(`/${handle}/wall`);
  await expect(page.getByRole("link", { name: /a treat/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^See .*'s page$/ })).toBeVisible();
  await shoot(page, "wall-no-tip-jar");

  // 8. Capitals in a link lead to the page, at its lowercase address.
  const upper = await page.request.get(`/${handle.toUpperCase()}`, { maxRedirects: 0 });
  expect(upper.status()).toBe(308);
  expect(new URL(upper.headers().location!, "http://x").pathname).toBe(`/${handle}`);
  await page.goto(`/${handle.toUpperCase()}/wall`);
  await expect(page).toHaveURL(new RegExp(`/${handle}/wall$`));

  // 1, 12. Profile: a save with no connection says so and keeps the name; a name too long says why.
  await page.goto("/home/settings/profile");
  await page.getByLabel("Name on your page").fill("Hana's Matcha Stall");
  await context.setOffline(true);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".alert")).toContainText(UNREACHABLE);
  await expect(page.getByLabel("Name on your page")).toHaveValue("Hana's Matcha Stall");
  await context.setOffline(false);
  await page.getByLabel("Name on your page").fill("x".repeat(45));
  await expect(page.getByTestId("name-hint")).toHaveText("Names can be up to 40 characters; this one is 45.");
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
  await shoot(page, "name-too-long");

  // 12. A notification switch flipped with no connection moves back, and says why.
  await page.goto("/home/settings/notifications");
  const sales = page.getByRole("switch", { name: /Sales and treats/ });
  await expect(sales).toBeChecked();
  await context.setOffline(true);
  await sales.click();
  await expect(page.getByTestId("notify-prefs-status")).toContainText(UNREACHABLE);
  await expect(sales).toBeChecked();
  await shoot(page, "notify-offline");
  await context.setOffline(false);

  // 11. The Settings row counts the kinds the Notifications page lists (7).
  for (const s of await page.getByRole("switch").all()) {
    if (await s.getAttribute("id") === "notify-quiet") continue;
    await s.click();
    await expect(page.getByTestId("notify-prefs-status")).toHaveText("Saved");
  }
  await page.goto("/home/settings");
  await expect(page.getByTestId("settings-notifications")).toContainText("All kinds off");
  await page.goto("/home/settings/notifications");
  await page.getByRole("switch", { name: /Sales and treats/ }).click();
  await expect(page.getByTestId("notify-prefs-status")).toHaveText("Saved");
  await page.getByRole("switch", { name: /Deadlines/ }).click();
  await expect(page.getByTestId("notify-prefs-status")).toHaveText("Saved");
  await page.goto("/home/settings");
  await expect(page.getByTestId("settings-notifications")).toContainText("2 of 7 kinds on");
  await shoot(page, "settings-count");
  await page.goto("/home/add");
  await shoot(page, "add-picker");

  // Offline requests log the browser's own network errors; nothing else may reach the console.
  expect(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch|Failed to load resource/.test(e))).toEqual([]);
});

/**
 * QA area B, finding 13: a public wall's top supporters were keyed by their account ids, which the
 * page sent with its data. Uses walls from earlier runs (the tip and group-order specs make them).
 */
test("a public wall sends no supporter's account id", async ({ request }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const walls = (await db.query<{ handle: string; payers: string[] }>(`select u.handle, array_agg(distinct pr.payer_user_id::text) as payers
    from payment_requests pr join messages m on m.payment_request_id = pr.id join users u on u.id = pr.payee_user_id
    where pr.status = 'paid' and m.public and pr.payer_user_id is not null and u.handle is not null
    group by u.handle order by count(*) desc limit 3`)).rows;
  await db.end();
  test.skip(walls.length === 0, "Needs walls from earlier runs: run the tip spec first");
  for (const w of walls) {
    const html = await (await request.get(`/${w.handle}/wall`)).text();
    expect(html).toContain("top-supporters");
    for (const id of w.payers) expect(html).not.toContain(id);
  }
});

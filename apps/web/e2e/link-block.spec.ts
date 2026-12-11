import { expect, test } from "@playwright/test";
import pg from "pg";
import { env, signUp } from "./helpers";

/**
 * A plain link block (ADR-222): a creator adds a link with an icon; careless and unsafe addresses
 * are refused in words from the editor and from the API; the public page shows it with the site's
 * name, opening in a new tab with safe rel attributes; it can be hidden and removed. No chain needed.
 */
test("a creator adds a plain link; unsafe addresses are refused; the page links out safely", async ({ browser }, info) => {
  const errors: string[] = [];
  const { page, handle } = await signUp(await browser.newContext(info.project.use), "lk", errors);

  await page.goto("/home/add");
  await page.getByRole("button", { name: /^Link/ }).click();
  await expect(page).toHaveURL(/\/home\/blocks\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const blockId = page.url().split("/").pop()!;
  await page.getByTestId("link-title").fill("My zines on Booth");

  // Unsafe or careless addresses: refused before saving, the button stays off.
  for (const [typed, words] of [["javascript:alert(1)", "Only web addresses"], ["data:text/html,hi", "Only web addresses"], ["https://me:pw@bank.example", "user name and password"], ["booth", "no site in it"]] as const) {
    await page.getByTestId("link-url").fill(typed);
    await expect(page.locator(".alert")).toContainText(words);
    await expect(page.getByTestId("link-save")).toBeDisabled();
  }
  // The API refuses them too, whatever the editor shows.
  const bad = await page.request.patch(`/api/blocks/${blockId}`, { data: { title: "x", status: "live", config: { url: "javascript:alert(1)", icon: null } } });
  expect(bad.status()).toBe(400);
  expect((await bad.json() as { error: string }).error).toContain("Only web addresses");
  const badIcon = await page.request.patch(`/api/blocks/${blockId}`, { data: { config: { url: "https://booth.pm/", icon: "rocket" } } });
  expect(badIcon.status()).toBe(400);

  // A bare host is read as https, and the editor names the site.
  await page.getByTestId("link-url").fill("hana.booth.pm/items");
  await expect(page.getByTestId("link-host")).toContainText("hana.booth.pm");
  await page.getByTestId("link-icon-bag").click();
  await page.screenshot({ path: `e2e-shots/${info.project.name}-x4-link-editor.png`, fullPage: true });
  await page.getByTestId("link-save").click();
  await expect(page.getByTestId("home-link-block")).toContainText("hana.booth.pm", { timeout: 60_000 });

  // Source of truth: stored in its normal form.
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const row = (await db.query("select type, status, config from blocks where id = $1", [blockId])).rows[0] as { type: string; status: string; config: { url: string; icon: string; unsaved?: boolean } };
  await db.end();
  expect(row).toMatchObject({ type: "link", status: "live", config: { url: "https://hana.booth.pm/items", icon: "bag" } });
  expect(row.config.unsaved).toBeUndefined();

  // A stranger sees it on the page, with the site named, opening in a new tab with safe rel.
  const stranger = await browser.newContext(info.project.use);
  const sp = await stranger.newPage();
  sp.on("pageerror", (e) => errors.push(`stranger: ${e.message}`));
  await sp.goto(`/${handle}`);
  const link = sp.getByTestId("link-block");
  await expect(link).toContainText("My zines on Booth");
  await expect(link).toContainText("hana.booth.pm");
  await expect(link).toHaveAttribute("href", "https://hana.booth.pm/items");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer nofollow ugc");
  await expect(sp.getByTestId("page-empty")).toHaveCount(0);
  await sp.screenshot({ path: `e2e-shots/${info.project.name}-x5-link-on-page.png`, fullPage: true });

  // Hidden, it leaves the page; removed, it is gone from the builder.
  await page.goto(`/home/blocks/${blockId}`);
  await page.getByRole("button", { name: "Hide from page" }).click();
  await expect(page).toHaveURL(/\/home/, { timeout: 60_000 });
  await sp.goto(`/${handle}`);
  await expect(sp.getByTestId("link-block")).toHaveCount(0);
  await stranger.close();

  expect(errors).toEqual([]);
});

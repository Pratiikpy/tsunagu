import { expect, test } from "@playwright/test";
import pg from "pg";
import { env, onTestnet, signUp } from "./helpers";

/** Settings (boards C_Settings, C_Notifications, C_Backup, C_Devices), as a creator uses them. */
test("a creator edits their name and line, chooses notifications, and checks their safety net", async ({ browser }, info) => {
  test.skip(onTestnet, "No chain involved; one run on the dev chain covers it");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(300_000);
  const errors: string[] = [];
  // A person in Manila: their browser's time zone is saved when they sign up, so quiet hours are
  // Manila's nights from the first day, before they ever open Settings.
  const { page, handle } = await signUp(await browser.newContext({ ...info.project.use, timezoneId: "Asia/Manila" }), "st", errors);
  const zoneOf = async () => {
    const c = new pg.Client({ connectionString: env.DATABASE_URL });
    await c.connect();
    const row = (await c.query("select notify_prefs from users where handle = $1", [handle])).rows[0]?.notify_prefs as { timeZone?: string } | null;
    await c.end();
    return row?.timeZone ?? null;
  };
  expect(await zoneOf()).toBe("Asia/Manila");

  // Home's gear opens Settings, with every row the design has.
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page).toHaveURL(/\/home\/settings$/);
  const nav = page.getByRole("navigation", { name: "Settings" });
  for (const row of ["Your link", "Page look", "Notifications", "If you lose this phone", "New phone and helper", "Fees", "Help"]) {
    await expect(nav.getByRole("link", { name: new RegExp(`^${row}`) })).toBeVisible();
  }
  await page.screenshot({ path: `e2e-shots/${info.project.name}-60-settings.png`, fullPage: true });

  // Name and line: saved, shown back here and on the public page; too long is refused.
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("radio", { name: "Cat" }).check();
  await page.screenshot({ path: `e2e-shots/${info.project.name}-64-profile.png`, fullPage: true });
  await page.getByLabel("Name on your page").fill("Hana's Stickers");
  await page.getByLabel("One line about you").fill("Stickers and washi tape from Quezon City");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/home\/settings\?saved=profile$/);
  await expect(page.getByTestId("profile-saved")).toBeVisible();
  await expect(page.getByTestId("settings-profile")).toContainText("Hana's Stickers");
  await page.goto(`/${handle}`);
  await expect(page.getByText("Stickers and washi tape from Quezon City")).toBeVisible();
  await expect(page.locator(".page-head .avatar")).toHaveClass(/avatar-cat/);
  await page.screenshot({ path: `e2e-shots/${info.project.name}-65-page-cat.png` });
  expect((await page.request.patch("/api/me", { data: { avatar: "dragon" } })).status()).toBe(400);
  expect((await page.request.patch("/api/me", { data: { bio: "x".repeat(161) } })).status()).toBe(400);

  // Notifications: turn one kind off and quiet hours off; it sticks after a reload and in the database.
  await page.goto("/home/settings/notifications");
  // The zone reads by its name, with its city ("Philippine Standard Time (Manila)"), not as Asia/Manila.
  await expect(page.getByTestId("notify-time-zone")).toContainText("11 pm to 7 am, ");
  await expect(page.getByTestId("notify-time-zone")).toContainText("(Manila)");
  await expect(page.getByRole("switch", { name: /^Sales and tips/ })).toBeChecked();
  await page.getByRole("switch", { name: /New supporters/ }).click();
  await expect(page.getByTestId("notify-prefs-status")).toHaveText("Saved");
  await page.getByRole("switch", { name: /Quiet hours/ }).click();
  await expect(page.getByTestId("notify-prefs-status")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByRole("switch", { name: /New supporters/ })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: /Quiet hours/ })).not.toBeChecked();
  await expect(page.getByRole("switch", { name: /^Money waiting for you/ })).toBeChecked();
  await page.screenshot({ path: `e2e-shots/${info.project.name}-61-notifications.png`, fullPage: true });
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  const prefs = (await db.query("select notify_prefs from users where handle = $1", [handle])).rows[0]?.notify_prefs as { off: string[]; quietHours: boolean; timeZone: string };
  await db.end();
  expect(prefs.off).toEqual(["supporters"]);
  expect(prefs.quietHours).toBe(false);
  expect(prefs.timeZone).toBe("Asia/Manila");
  expect((await page.request.patch("/api/me", { data: { timeZone: "Not/AZone" } })).status()).toBe(400);
  expect(await zoneOf()).toBe("Asia/Manila");
  expect((await page.request.patch("/api/me", { data: { notifyPrefs: { off: ["nope"], quietHours: true, timeZone: "UTC" } } })).status()).toBe(400);

  // If you lose this phone: the backup story, and the wallet the money returns to opens.
  await page.goto("/home/settings/backup");
  await expect(page.getByRole("heading", { name: "If you lose this phone" })).toBeVisible();
  await page.getByRole("button", { name: "Use the test wallet instead" }).click();
  await expect(page.getByTestId("wallet-check-ok")).toContainText("It opens", { timeout: 60_000 });
  await page.screenshot({ path: `e2e-shots/${info.project.name}-62-backup.png`, fullPage: true });

  // New phone and helper: the steps, and the helper's real status.
  await page.goto("/home/settings/devices");
  await expect(page.getByTestId("move-steps").locator("li")).toHaveCount(4);
  await expect(page.getByTestId("helper-status")).toHaveText("Not set up");
  await expect(page.getByRole("link", { name: "Set up a helper" })).toHaveAttribute("href", "/helper");
  await page.screenshot({ path: `e2e-shots/${info.project.name}-63-devices.png`, fullPage: true });

  // Help and fees.
  await page.goto("/home/settings/help#fees");
  await expect(page.getByRole("heading", { name: "Fees" })).toBeVisible();

  // The hub on a desktop.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/home/settings");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "e2e-shots/desktop-60-settings.png", fullPage: true });
  expect(errors).toEqual([]);
});

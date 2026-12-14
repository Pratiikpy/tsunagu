import { expect, test, type Page } from "@playwright/test";
import { onTestnet, person, startMining } from "./helpers";

/**
 * QA area A, findings 2 and 3 (8 Dec): every date a person reads is in their own time zone, and a
 * server in another zone never makes the page mismatch while it hydrates. A creator in Honolulu
 * and a fan in Tokyo (neither the server's zone): the fan's pocket, with a hold in Recent
 * activity, threw React #418; /pocket/held showed the deadline in the server's zone.
 */

async function startOrder(page: Page): Promise<string> {
  await page.goto("/home/orders/new");
  await page.getByLabel("What are you ordering?").fill("Risograph zine run");
  await page.getByLabel("Price per person (CKB)").fill("7");
  await page.getByLabel("People needed").fill("3");
  await page.getByRole("button", { name: "3 days", exact: true }).click();
  await page.getByRole("button", { name: "Publish group order" }).click();
  await expect(page).toHaveURL(/\/home\/orders\/[0-9a-f-]{36}\/share$/, { timeout: 120_000 });
  return page.url().split("/").slice(-2)[0] as string;
}

/** The deadline as the page's own browser writes it in its own zone (what LocalTime shows, in its one en-GB style). */
// Deadlines name the zone too ("Thu 17 Dec, 05:45 GMT-10", LocalTime weekdayDateTime).
const local = (page: Page, iso: string, weekday = false) => page.evaluate(([d, w]) => new Date(d as string).toLocaleString("en-GB",
  { ...(w ? { weekday: "short" as const, timeZoneName: "short" as const } : {}), day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }), [iso, weekday] as const);

test("dates are in each viewer's own zone and pages hydrate cleanly away from the server's zone", async ({ browser }, info) => {
  test.skip(onTestnet, "dev chain run");
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(1_200_000);
  const machineZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  expect(machineZone).not.toBe("Pacific/Honolulu");
  expect(machineZone).not.toBe("Asia/Tokyo");
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext({ ...info.project.use, timezoneId: "Pacific/Honolulu" }), "tzc", errors);
  const id = await startOrder(creator.page);
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });

  const fan = await person(await browser.newContext({ ...info.project.use, timezoneId: "Asia/Tokyo" }), "tzf", errors);
  await fan.page.goto(`/${creator.handle}/order/${id}`);
  await fan.page.getByRole("button", { name: /Hold .* CKB and join/ }).click();
  await expect(fan.page.getByTestId("order-held")).toBeVisible({ timeout: 300_000 });
  const deadline = ((await (await fan.page.request.get(`/api/campaigns/${id}`)).json()) as { deadline?: string; deadlineAt?: string });
  const iso = (deadline.deadline ?? deadline.deadlineAt) as string;
  expect(iso).toBeTruthy();

  // The fan's pocket, server-rendered with a hold in Recent activity: no hydration error.
  await fan.page.goto("/pocket");
  await expect(fan.page.locator(".activity li").first()).toBeVisible({ timeout: 60_000 });
  await fan.page.waitForLoadState("networkidle");
  // /pocket/held: the deadline in Tokyo time, as the fan's own browser writes it.
  await fan.page.goto("/pocket/held");
  await expect(fan.page.getByTestId("held-item").first()).toContainText(`If not, it goes back after ${await local(fan.page, iso)}`);
  await fan.page.screenshot({ path: `e2e-shots/${info.project.name}-tz-held-tokyo.png`, fullPage: true });

  // The creator's order page: the same deadline in Honolulu time.
  await creator.page.goto(`/home/orders/${id}`);
  await expect(creator.page.getByText(`Closes ${await local(creator.page, iso, true)}`).first()).toBeVisible();
  await creator.page.goto("/pocket");
  await creator.page.waitForLoadState("networkidle");
  await stop();
  expect(errors.filter((e) => /418|hydrat/i.test(e))).toEqual([]);
  expect(errors).toEqual([]);
});

import { expect, test } from "@playwright/test";

/** Shared states that need no chain: not found, and offline. */
test("an unknown name is a 404 that offers to find someone or claim the name", async ({ page, request }, info) => {
  const name = `free${Date.now().toString(36)}`;
  expect((await request.get(`/${name}`)).status()).toBe(404);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) errors.push(m.text()); });
  await page.goto(`/${name}`);
  await expect(page.getByRole("heading", { name: `There's no page at mytsunagu.online/${name}` })).toBeVisible();
  await expect(page.getByTestId("nf-claim")).toContainText("This name is free");
  await page.screenshot({ path: `e2e-shots/${info.project.name}-17-not-found.png`, fullPage: true });
  await page.getByRole("link", { name: `Claim mytsunagu.online/${name}` }).click();
  await expect(page.getByLabel("Claim your link")).toHaveValue(name);
  // A receipt that does not exist is also a 404, without a claim offer.
  expect((await request.get("/r/doesnotexist")).status()).toBe(404);
  await page.goto("/r/doesnotexist");
  await expect(page.getByRole("heading", { name: "This page doesn't exist" })).toBeVisible();
  await expect(page.getByTestId("nf-claim")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("going offline shows the banner, and coming back removes it", async ({ page, context }, info) => {
  await page.goto("/start");
  await expect(page.getByTestId("offline")).toHaveCount(0);
  await context.setOffline(true);
  await expect(page.getByTestId("offline")).toBeVisible();
  await page.screenshot({ path: `e2e-shots/${info.project.name}-18-offline.png` });
  await context.setOffline(false);
  await expect(page.getByTestId("offline")).toHaveCount(0);
});

import { expect, test } from "@playwright/test";
import { addTipJar, person, startMining } from "./helpers";

/** The stream overlay: transparent, a sample on ?test=1, and a new treat with a note pops up. */
test("a treat with a note pops up on the creator's stream overlay", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run per suite");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "o", errors);
  await addTipJar(creator.page);
  await creator.page.goto("/home");
  await expect(creator.page.getByTestId("overlay-link")).toContainText(`tsunagu/overlay/${creator.handle}`);
  await creator.page.goto("/pocket");
  await creator.page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(creator.page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });

  // OBS: a separate browser with the overlay open. It starts empty and transparent.
  const obs = await (await browser.newContext({ viewport: { width: 800, height: 450 } })).newPage();
  obs.on("console", (m) => { if (m.type() === "error") errors.push(`obs: ${m.text()}`); });
  await obs.goto(`/overlay/${creator.handle}?test=1`);
  await expect(obs.getByTestId("overlay-card")).toContainText("This is how a treat will look");
  expect(await obs.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  await obs.screenshot({ path: "e2e-shots/overlay-sample.png" });
  await obs.goto(`/overlay/${creator.handle}`);
  await expect(obs.getByTestId("overlay-card")).toHaveCount(0);

  const fan = await person(await browser.newContext(info.project.use), "p", errors);
  await fan.page.goto(`/${creator.handle}/treat`);
  await fan.page.getByRole("button", { name: "5 CKB", exact: true }).click();
  await fan.page.getByLabel("Say something nice (optional)").fill("Hello from chat!");
  await fan.page.getByRole("button", { name: "Send 5 CKB treat" }).click();
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });

  const card = obs.getByTestId("overlay-card");
  await expect(card).toContainText("5 CKB", { timeout: 30_000 });
  await expect(card).toContainText(`from ${fan.handle}`);
  await expect(card).toContainText("Hello from chat!");
  await obs.screenshot({ path: "e2e-shots/overlay-treat.png" });
  // It leaves after a few seconds, ready for the next one.
  await expect(card).toHaveCount(0, { timeout: 15_000 });
  // Junk and unknown names are refused plainly.
  expect((await obs.request.get(`/api/overlay/${creator.handle}?after=not-a-date`)).status()).toBe(400);
  expect((await obs.request.get("/api/overlay/nobody_here_xyz")).status()).toBe(404);
  await stop();
  expect(errors).toEqual([]);
});

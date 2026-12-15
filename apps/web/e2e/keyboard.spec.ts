import { expect, test, type Page } from "@playwright/test";
import { addTipJar, person, startMining } from "./helpers";

/**
 * Keyboard only (WCAG 2.1.1, 2.4.7): a person who never touches a mouse can claim a link and make a
 * key, and a fan can send a treat. Every control reached by Tab shows a visible focus outline.
 */
async function tabTo(page: Page, name: RegExp, max = 60): Promise<void> {
  const seen: string[] = [];
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    // The focused element's accessible-ish name, and whether a visible ring marks it: an outline on
    // the control or on the wrapper that draws it (`.field:focus-within`), at most two levels up.
    const f = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const label = (el.getAttribute("aria-label") ?? (el as HTMLElement).innerText ?? "").replace(/\s+/g, " ").trim();
      const labelled = el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent?.trim() ?? "" : "";
      let ring = false;
      for (let node: Element | null = el, depth = 0; node && depth < 3; node = node.parentElement, depth++) {
        const st = getComputedStyle(node);
        if (st.outlineStyle !== "none" && parseFloat(st.outlineWidth) >= 2) { ring = true; break; }
      }
      return { label: label || labelled, ring };
    });
    if (!f) continue;
    seen.push(f.label);
    if (name.test(f.label)) {
      expect(f.ring, `focus ring on "${f.label}"`).toBe(true);
      return;
    }
  }
  throw new Error(`Never reached ${name} with Tab; focus went through: ${JSON.stringify(seen.slice(0, 6))}`);
}

test("a person can claim a link and make a key with the keyboard alone", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run");
  const context = await browser.newContext({ ...info.project.use, hasTouch: false, isMobile: false });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  await page.goto("/start");
  const handle = `kb${Date.now().toString(36)}`;
  await page.locator("body").click({ position: { x: 1, y: 1 } });
  await tabTo(page, /^Claim your link$/); // the name field, named by its label
  await page.keyboard.type(handle);
  await tabTo(page, new RegExp(`Claim mytsunagu.online/${handle}`));
  await page.keyboard.press("Enter");
  await tabTo(page, /Make my passkey/);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/look$/, { timeout: 60_000 });
  await tabTo(page, /Use Sticker/);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/home$/, { timeout: 60_000 });
});

test("a fan can send a treat with the keyboard alone", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run");
  test.setTimeout(600_000);
  const errors: string[] = [];
  const stop = startMining();
  const creator = await person(await browser.newContext(info.project.use), "kc", errors);
  await addTipJar(creator.page);
  const fan = await person(await browser.newContext({ ...info.project.use, hasTouch: false, isMobile: false }), "kd", errors);
  await fan.page.goto(`/${creator.handle}`);
  await tabTo(fan.page, /^Send \S+ a treat /);
  await fan.page.keyboard.press("Enter");
  await expect(fan.page).toHaveURL(/\/treat/, { timeout: 60_000 });
  await tabTo(fan.page, /^5 CKB\b/);
  await fan.page.keyboard.press("Space");
  await tabTo(fan.page, /Send 5 CKB treat/);
  await fan.page.keyboard.press("Enter");
  await expect(fan.page.getByTestId("tip-paid")).toBeVisible({ timeout: 180_000 });
  await stop();
  expect(errors).toEqual([]);
});

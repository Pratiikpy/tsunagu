import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** The public site's subpages: each answers its question, links to the rest, and fits any width. */
const PAGES = [
  ["/how-it-works", /never held by us/i],
  ["/for", /many ways to get paid/i],
  ["/lightning", /any Bitcoin Lightning wallet/i],
  ["/for/selling", /Sell things/i],
  ["/for/group-orders", /enough people join/i],
  ["/for/replies", /when you deliver/i],
  ["/for/tips-and-members", /support you/i],
  ["/for/settle-up", /settle up with real money/i],
  ["/fees", /when you're paid/i],
  ["/developers", /HTTP 402/i],
  ["/help", /Questions people ask/i],
] as const;

test("every subpage loads with its own title, no errors and no sideways scroll", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  for (const [path, title] of PAGES) {
    const r = await page.goto(path);
    expect(r?.status(), path).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
  expect(errors).toEqual([]);
  // An unknown use is a 404 page (its console line is the browser's own note about the status).
  expect(await page.goto("/for/nothing-here").then((r) => r?.status())).toBe(404);
});

test("the pages link to each other, from the menu on a phone and the nav on a desktop", async ({ page }, info) => {
  await page.goto("/");
  if (info.project.name === "phone") {
    await page.getByText("Menu", { exact: true }).click();
    await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Fees" }).click();
  } else {
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Fees" }).click();
  }
  await expect(page).toHaveURL(/\/fees$/);
  await page.getByRole("navigation", { name: "Footer" }).getByRole("link", { name: "For developers" }).click();
  await expect(page).toHaveURL(/\/developers$/);
  await expect(page.locator("pre.site-code")).toContainText("Authorization: Payment");
});

test("the fees page states this deployment's real fee and minimum pocket", async ({ page }) => {
  await page.goto("/fees");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("1%");
  await expect(page.getByText(/at least 200 CKB/)).toBeVisible();
});

/** The truth pass of the site audit (08) and the Fiber audit (09): what each page must and must not claim. */
test("the subpages claim only what is true: held money is released, the hub's powers are named, titles say Tsunagu once", async ({ page }) => {
  for (const [path] of PAGES) {
    await page.goto(path);
    const text = await page.locator("main").innerText();
    for (const claim of [/by itself/i, /nothing to claim/i, /in the middle/i, /nobody holds it in between/i, /(can't|cannot|can&apos;t|never|won't) (take or )?freeze/i, /for nobody else/i, /only the payer can know/i])
      expect(text, `${path} ${claim}`).not.toMatch(claim);
    expect((await page.title()).match(/Tsunagu/g)?.length ?? 0, `${path} title`).toBe(1);
    await expect(page.getByTestId("site-status").first(), path).toContainText("test CKB");
  }
  await page.goto("/help");
  await page.getByText("What does a Lightning payment cost?").click();
  await expect(page.getByText(/at most a fifth of what the fan pays/)).toBeVisible();
  await page.getByText("Can fans pay with Bitcoin?").click();
  await expect(page.getByText(/^Soon\./)).toBeVisible();
  await page.getByText("Can Tsunagu take my money?").click();
  await expect(page.getByText(/Its hub can close your pocket without you/)).toBeVisible();
  // Held money is released when the organizer opens Tsunagu or when the hold's own time runs out (ADR-202).
  await page.getByText("How long can money wait?").click();
  await expect(page.getByText(/never more than 14 days after the payer joined/)).toBeVisible();
  await page.goto("/for/group-orders");
  await expect(page.getByTestId("use-note")).toContainText("It doesn't cover delivery");
  await page.goto("/developers");
  await expect(page.getByText(/isn't a secret only you hold/)).toBeVisible();
  for (const code of ["401", "409", "502"]) await expect(page.locator("table.site-table th code", { hasText: code })).toBeVisible();
  await page.goto("/how-it-works");
  await expect(page.getByText(/before it expires, an hour for most payments/)).toBeVisible();
  await expect(page.locator("#waits")).toContainText("as soon as the organizer opens Tsunagu");
  await expect(page.locator("#honest")).toContainText("run end to end on Fiber's public test network");
  // What is still local-only says so where it is offered.
  await expect(page.getByTestId("keepsake-status")).toContainText("Coming to the public test network");
  // The receive limit on the test network is answered in Help, where limits are asked about (ADR-185).
  await page.goto("/help");
  await page.getByText("Is there a limit on what I can receive?").click();
  await expect(page.getByTestId("receive-limit")).toContainText("On the test network, a pocket can receive");
});

test("every subpage shows its own picture, named for screen readers, at 320, 390 and 1440 with no sideways scroll", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const seen = new Set<string>();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path] of PAGES) {
      await page.goto(path);
      const art = page.getByTestId("hero-art").locator("svg");
      await expect(art, path).toHaveCount(1);
      await expect(art, path).toBeVisible();
      await expect(art, path).toHaveAttribute("role", "img");
      const label = (await art.getAttribute("aria-label")) ?? "";
      expect(label.length, `${path} picture has a name`).toBeGreaterThan(20);
      if (width === 390) seen.add(label);
      const box = await art.boundingBox();
      expect(box!.width, `${path} picture fits at ${width}`).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
  // Each page tells its own idea: no two pictures share a description.
  expect(seen.size).toBe(PAGES.length);
  expect(errors).toEqual([]);
});

test("the landing's motion piece loops, can be paused, and keeps its size while it moves", async ({ page }) => {
  await page.goto("/");
  const figure = page.getByRole("figure", { name: "How a payment moves" });
  await expect(figure.getByRole("img")).toHaveAttribute("aria-label", /taps Pay/);
  await expect(figure.getByRole("listitem")).toHaveCount(3);
  const stage = figure.locator(".hw-stage");
  const before = await stage.boundingBox();
  expect(await page.locator(".hw-coin").evaluate((e) => getComputedStyle(e).animationName)).toBe("hw-coin");
  await page.waitForTimeout(2500);
  expect(await stage.boundingBox()).toEqual(before);
  const button = figure.getByRole("button", { name: "Pause the animation" });
  await button.click();
  await expect(figure).toHaveAttribute("data-paused", "true");
  expect(await page.locator(".hw-coin").evaluate((e) => getComputedStyle(e).animationPlayState)).toBe("paused");
  await figure.getByRole("button", { name: "Play the animation" }).click();
  await expect(figure).toHaveAttribute("data-paused", "false");
});

test("with reduced motion the motion piece is a still frame with no pause button", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const figure = page.getByRole("figure", { name: "How a payment moves" });
  await expect(figure.getByRole("img")).toBeVisible();
  for (const part of [".hw-coin", ".hw-plus", ".hw-thanks"]) {
    expect(await page.locator(part).evaluate((e) => getComputedStyle(e).animationName), part).toBe("none");
  }
  // The still frame tells the whole story: the payment landed and the thank-you is showing.
  expect(await page.locator(".hw-plus").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
  expect(await page.locator(".hw-thanks").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
  await expect(figure.getByRole("button")).toBeHidden();
  await page.goto("/how-it-works");
  expect(await page.locator("[data-art] .art-bob").first().evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
});

test("Lightning and keepsakes say plainly what is built and what is coming", async ({ page }) => {
  await page.goto("/lightning");
  await expect(page.getByTestId("lightning-status")).toContainText("Coming to the public test network");
  await expect(page.getByText(/Not for money that waits/)).toBeVisible();
  await expect(page.getByText(/up to 12 days/)).toBeVisible();
  await page.goto("/fees#lightning");
  await expect(page.locator("#lightning")).toContainText("doesn't apply to Lightning payments");
  await expect(page.locator("#keepsakes")).toContainText("About 300 CKB");
  await page.goto("/how-it-works#keepsakes");
  await expect(page.getByTestId("keepsake-status")).toContainText("Coming to the public test network");
  await expect(page.locator("#keepsakes svg[role=img]")).toHaveAttribute("aria-label", /comes back when it is melted/);
  await page.goto("/help");
  await page.getByText("Why can't Lightning pay for a group order or a goal?").click();
  await expect(page.getByText(/held for about a day/)).toBeVisible();
  await page.getByRole("navigation", { name: "Footer" }).getByRole("link", { name: "Lightning" }).click();
  await expect(page).toHaveURL(/\/lightning$/);
});

test("the subpages and their pictures pass axe (WCAG 2.2 AA, serious and critical)", async ({ page }) => {
  const found: Record<string, string[]> = {};
  for (const path of ["/", ...PAGES.map(([p]) => p)]) {
    await page.goto(path);
    const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
    if (bad.length) found[path] = bad;
  }
  expect(found).toEqual({});
});

import { expect, test } from "@playwright/test";

/** Web protections from docs/SECURITY.md §3.5, checked from outside. */
test("pages carry a strict CSP with a per-request nonce, and Next's scripts use it", async ({ page }) => {
  const first = await page.goto("/start");
  const csp = first!.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("script-src 'self' 'nonce-");
  expect(csp).toContain("'strict-dynamic'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("frame-ancestors 'none'");
  const nonce = /'nonce-([^']+)'/.exec(csp)![1];
  const scripts = await page.locator("script").evaluateAll((els) => els.map((e) => (e as HTMLScriptElement).nonce));
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.every((n) => n === nonce)).toBe(true);
  // A fresh nonce on every request.
  const again = await page.goto("/start");
  expect(/'nonce-([^']+)'/.exec(again!.headers()["content-security-policy"]!)![1]).not.toBe(nonce);
  // The embed card is the only frameable page.
  const embedCsp = (await page.request.get("/embed/nobody/00000000-0000-0000-0000-000000000000")).headers()["content-security-policy"] ?? "";
  expect(embedCsp).toContain("frame-ancestors *");
});

test("a request that changes something is refused from another site", async ({ request }) => {
  const r = await request.post("/api/ledgers", { headers: { origin: "https://evil.example", "content-type": "application/json" }, data: { title: "x" } });
  expect(r.status()).toBe(403);
  const r2 = await request.post("/api/blocks", { headers: { "sec-fetch-site": "cross-site", "content-type": "application/json" }, data: { type: "tip" } });
  expect(r2.status()).toBe(403);
});

test("the apps API is rate-limited per client", async ({ request }, info) => {
  test.skip(info.project.name !== "phone", "one run: the limit is shared");
  let limited = 0;
  for (let i = 0; i < 70; i++) if ((await request.get("/api/x/nobody_here_xyz")).status() === 429) limited++;
  expect(limited).toBeGreaterThan(0);
});

test("a pocket whose code was altered on the way is refused, not run", async ({ browser }, info) => {
  test.skip(info.project.name !== "phone", "one run");
  const { signUp } = await import("./helpers");
  const errors: string[] = [];
  const { page } = await signUp(await browser.newContext(info.project.use), "sri", errors);
  // A CDN or proxy swaps one byte of the pocket's WASM.
  await page.route("**/pocket/tsunagu_pocket_wasm_bg.*.wasm", async (route) => {
    const res = await route.fetch();
    const body = Buffer.from(await res.body());
    body[body.length - 1] = (body[body.length - 1]! ^ 0xff) & 0xff;
    await route.fulfill({ response: res, body });
  });
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "didn't match" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("balance")).toHaveCount(0);
});

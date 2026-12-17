import { expect, test, type Page } from "@playwright/test";

/** A platform passkey in Chrome's virtual authenticator: discoverable, user-verifying, with PRF. */
async function addPasskeyDevice(page: Page, opts: { verified?: boolean; prf?: boolean } = {}) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true,
      isUserVerified: opts.verified ?? true, automaticPresenceSimulation: true, hasPrf: opts.prf ?? true },
  });
  return { cdp, authenticatorId };
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

const uniqueHandle = () => `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

test("claim a link, make a passkey, sign out and sign back in", async ({ page }, info) => {
  const errors = watchErrors(page);
  await addPasskeyDevice(page);
  const handle = uniqueHandle();

  // Signed out, the root is the landing page; Claim your link leads to sign-up.
  await page.goto("/");
  await page.getByRole("link", { name: "Claim your link" }).first().click();
  await expect(page).toHaveURL(/\/start$/);
  await expect(page.getByRole("heading", { name: "Claim your link", level: 1 })).toBeVisible();
  await page.screenshot({ path: `e2e-shots/${info.project.name}-1-claim-empty.png`, fullPage: true });

  await page.getByLabel("Claim your link").fill(handle);
  await expect(page.locator("#claim-status")).toHaveText("Available");
  await expect(page.locator(".pill.ok")).toBeVisible();
  await page.screenshot({ path: `e2e-shots/${info.project.name}-2-claim-available.png`, fullPage: true });
  await page.getByRole("button", { name: `Claim mytsunagu.online/${handle}` }).click();

  await expect(page.getByRole("heading", { name: "Make your passkey" })).toBeVisible();
  await page.screenshot({ path: `e2e-shots/${info.project.name}-3-key.png`, fullPage: true });
  await page.getByRole("button", { name: "Make my passkey" }).click();

  // Step 3 of 3: pick a look. The choice is saved and the home shows it.
  await expect(page).toHaveURL(/\/look$/);
  await page.getByRole("radio", { name: "Mochi" }).click();
  await page.screenshot({ path: `e2e-shots/${info.project.name}-4a-look.png`, fullPage: true });
  await page.getByRole("button", { name: "Use Mochi" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole("heading", { name: `Welcome, ${handle}!` })).toBeVisible();
  await expect(page.getByTestId("my-link")).toHaveText(`tsunagu/${handle}`);
  await expect(page.getByText("Mochi look")).toBeVisible();
  await page.screenshot({ path: `e2e-shots/${info.project.name}-4-home.png`, fullPage: true });

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/signin$/);
  await page.goto("/home");
  await expect(page).toHaveURL(/\/signin\?next=%2Fhome$/);
  await page.screenshot({ path: `e2e-shots/${info.project.name}-5-signin.png`, fullPage: true });

  await page.getByRole("button", { name: "Sign in with my passkey" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByTestId("my-link")).toHaveText(`tsunagu/${handle}`);

  // A push tapped while signed out keeps its target through sign-in (QA area F, E1).
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/signin$/);
  await page.goto("/money/waiting");
  await expect(page).toHaveURL(/\/signin\?next=%2Fmoney%2Fwaiting$/);
  await page.getByRole("button", { name: "Sign in with my passkey" }).click();
  await expect(page).toHaveURL(/\/money\/waiting$/);
  await expect(page.getByRole("heading", { name: "Waiting for you" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a taken name, a reserved name and a malformed name are refused before any passkey prompt", async ({ page }) => {
  const errors = watchErrors(page);
  await addPasskeyDevice(page);
  const handle = uniqueHandle();
  await page.goto("/start");
  await page.getByLabel("Claim your link").fill(handle);
  await page.getByRole("button", { name: `Claim mytsunagu.online/${handle}` }).click();
  await page.getByRole("button", { name: "Make my passkey" }).click();
  await expect(page).toHaveURL(/\/look$/);
  await page.goto("/home");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/signin$/);

  await page.goto("/start");
  await page.getByLabel("Claim your link").fill(handle);
  await expect(page.locator("#claim-status")).toHaveText("Someone already has this name");
  await expect(page.getByRole("button", { name: `Claim mytsunagu.online/${handle}` })).toBeDisabled();
  await page.getByLabel("Claim your link").fill("admin");
  await expect(page.locator("#claim-status")).toHaveText("This name belongs to a Tsunagu page. Try another");
  await page.getByLabel("Claim your link").fill("ab");
  await expect(page.locator("#claim-status")).toHaveText(/3 to 30 characters/);
  // The field stays usable: the typed text is still visible and editable.
  await expect(page.getByLabel("Claim your link")).toBeEditable();
  // As you type, capitals are lowered, a hyphen becomes _, other symbols are left out, and it says why.
  await page.getByLabel("Claim your link").fill("");
  await page.getByLabel("Claim your link").pressSequentially("Hana-Draws!");
  await expect(page.getByLabel("Claim your link")).toHaveValue("hana_draws");
  await expect(page.getByTestId("claim-changed")).toContainText("Links use only lowercase letters, numbers and _");
  // A clean last keystroke keeps the note about the earlier change (QA area A, finding 9).
  await page.getByLabel("Claim your link").pressSequentially("x");
  await expect(page.getByTestId("claim-changed")).toBeVisible();
  // Three spaces become ___, which has no letter or digit: refused, not "Available".
  await page.getByLabel("Claim your link").fill("");
  await page.getByLabel("Claim your link").pressSequentially("   ");
  await expect(page.getByLabel("Claim your link")).toHaveValue("___");
  await expect(page.locator("#claim-status")).toHaveText("Use at least one letter or number");
  await expect(page.getByRole("button", { name: "Claim mytsunagu.online/___" })).toBeDisabled();
  expect((await page.request.post("/api/auth/register/options", { data: { handle: "___" } })).status()).toBe(409);
  expect(errors.filter((e) => !e.includes("409"))).toEqual([]);
});

test("cancelling the passkey prompt keeps the person on the key step with a kind message", async ({ page }) => {
  const errors = watchErrors(page);
  // No user verification possible: the ceremony fails like a cancelled prompt.
  await addPasskeyDevice(page, { verified: false });
  const handle = uniqueHandle();
  await page.goto("/start");
  await page.getByLabel("Claim your link").fill(handle);
  await page.getByRole("button", { name: `Claim mytsunagu.online/${handle}` }).click();
  await page.getByRole("button", { name: "Make my passkey" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "You closed the prompt" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Make your passkey" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Make my passkey" })).toBeEnabled();
  expect(errors.filter((e) => !/NotAllowedError|aborted/i.test(e))).toEqual([]);
});

test("signing in on a device with no passkey for the site says so and how to sign in", async ({ page }) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page);
  await addPasskeyDevice(page); // an authenticator holding no Tsunagu passkey
  await page.goto("/signin");
  await page.getByRole("button", { name: "Sign in with my passkey" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "this device has no passkey for Tsunagu" });
  await expect(alert).toBeVisible({ timeout: 120_000 });
  await expect(alert).toContainText("Sign in on the device where you made your key");
  await expect(page.getByRole("alert").filter({ hasText: "You closed the prompt" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign in with my passkey" })).toBeEnabled();
  expect(errors.filter((e) => !/NotAllowedError|aborted/i.test(e))).toEqual([]);
});

test("API refuses junk: bad JSON, a forged session cookie, and a registration with no handle", async ({ request }) => {
  expect((await request.post("/api/auth/register/verify", { data: "not json", headers: { "content-type": "application/json" } })).status()).toBe(400);
  expect((await request.post("/api/auth/login/verify", { data: {} })).status()).toBe(400);
  expect((await request.post("/api/auth/register/options", { data: { handle: "" } })).status()).toBe(409);
  const home = await request.get("/home", { headers: { cookie: "tsunagu_session=forged" }, maxRedirects: 0 });
  expect([302, 307, 308]).toContain(home.status());
});

test("a passkey that can't lock a backup is caught at sign-up, before the account exists", async ({ page }, info) => {
  const errors = watchErrors(page);
  const weak = await addPasskeyDevice(page, { prf: false });
  const handle = uniqueHandle();

  await page.goto("/start");
  await page.getByLabel("Claim your link").fill(handle);
  await expect(page.locator("#claim-status")).toHaveText("Available");
  await page.getByRole("button", { name: `Claim mytsunagu.online/${handle}` }).click();
  await page.getByRole("button", { name: "Make my passkey" }).click();

  // Told now, with the way forward, instead of at "Open my pocket".
  await expect(page.getByTestId("weak-passkey")).toBeVisible();
  await expect(page.getByTestId("weak-passkey").getByRole("alert")).toContainText("can't lock your pocket's backup");
  await expect(page).toHaveURL(/\/start/);
  await page.screenshot({ path: `e2e-shots/${info.project.name}-weak-passkey.png`, fullPage: true });

  // No account was made: nobody is signed in.
  expect((await page.request.get(`/api/handles/check?names=${handle}`)).status()).toBe(401);

  // A passkey that can lock a backup goes straight through.
  await weak.cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: weak.authenticatorId });
  await addPasskeyDevice(page);
  await page.getByRole("button", { name: "Try another passkey" }).click();
  await expect(page).toHaveURL(/\/look$/);
  expect(errors).toEqual([]);
});

import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/** Dev chain only: these tests need Fiber's local environment running (testnet/wsl/env_up.sh). */
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

async function rpc(url: string, method: string, params: unknown[], token?: string) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await r.json()) as { result?: unknown; error?: unknown };
  if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
  return j.result;
}

async function passkeyWithPrf(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
}

test.describe.configure({ mode: "serial" });

test("a new user opens a pocket on the dev chain and sees the balance the hub holds", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "one funded pocket per run is enough");
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await passkeyWithPrf(page);
  const handle = `p${Date.now().toString(36)}`;
  await page.goto("/start");
  await page.getByLabel("Claim your link").fill(handle);
  await page.getByRole("button", { name: `Claim mytsunagu.online/${handle}` }).click();
  await page.getByRole("button", { name: "Make my passkey" }).click();
  await expect(page).toHaveURL(/\/look$/);
  await page.getByRole("button", { name: "Use Sticker" }).click();
  await expect(page).toHaveURL(/\/home$/);
  // Home's step leads to the guided start (PLAN 10.2, e2e/get-started.spec.ts); this spec opens the pocket screen itself.
  await page.getByRole("link", { name: /Set up your pocket/ }).click();
  await expect(page).toHaveURL(/\/start\/pocket$/);
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();

  // The dev chain only moves when blocks are mined: mine while the pocket waits for confirmation.
  let done = false;
  const miner = (async () => {
    while (!done) {
      await rpc(env.CKB_RPC_URL!, "generate_block", []).catch(() => {});
      await new Promise((r) => setTimeout(r, 1000));
    }
  })();
  const card = page.getByTestId("balance");
  await expect(card).toBeVisible({ timeout: 240_000 });
  done = true;
  await miner;
  await page.screenshot({ path: `e2e-shots/${info.project.name}-6-pocket.png`, fullPage: true });

  await expect(card).toContainText("400 CKB");
  const channelId = await card.getAttribute("data-channel-id");
  expect(channelId).toMatch(/^0x[0-9a-f]{64}$/);
  // Source of truth: the hub's own record of this channel. Its "remote" side is the pocket.
  const hub = (await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as { channels: Array<{ channel_id: string; remote_balance: string; state: { state_name: string } }> };
  const ch = hub.channels.find((c) => c.channel_id === channelId);
  expect(ch?.state.state_name).toBe("ChannelReady");
  expect(BigInt(ch!.remote_balance)).toBe(40_000_000_000n);
  // The backup was saved before the pocket signed anything.
  const kit = await page.request.get("/api/pocket/kit");
  expect(kit.status()).toBe(200);
  const sealed = (await kit.json()) as { version: number; ciphertext: string };
  expect(sealed.version).toBeGreaterThan(0);
  expect(sealed.ciphertext).not.toContain("root");
  expect(errors).toEqual([]);
});

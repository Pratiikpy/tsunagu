import { expect, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";
import { readFileSync } from "node:fs";

/**
 * Shared helpers: hub and chain reads, and a signed-up person with a pocket. The same specs run on
 * the dev chain (default) and on the public testnet (TSUNAGU_TESTNET=1, with the testnet app's
 * environment loaded): there each pocket is filled from a QA wallet with 500 CKB (400 to spend, as
 * the dev funder gives), the testnet hub is read, and nothing is mined.
 */
export const onTestnet = process.env.TSUNAGU_TESTNET === "1";
export const env: Record<string, string | undefined> = onTestnet ? { ...process.env } : Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

export async function rpc(url: string, method: string, params: unknown[], token?: string) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = (await r.json()) as { result?: unknown; error?: unknown };
  if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
  return j.result;
}
export const hubChannel = async (id: string) => ((await rpc(env.HUB_RPC_URL!, "list_channels", [{ include_closed: true }], env.LSP_OPERATOR_TOKEN)) as
  { channels: Array<{ channel_id: string; remote_balance: string }> }).channels.find((c) => c.channel_id === id);

export async function person(context: BrowserContext, label: string, errors: string[]): Promise<{ page: Page; handle: string }> {
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${label}: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  const handle = `${label}${Date.now().toString(36)}`;
  await page.goto("/start");
  await page.getByLabel("Claim your link").fill(handle);
  await page.getByRole("button", { name: `Claim mytsunagu.online/${handle}` }).click();
  await page.getByRole("button", { name: "Make my passkey" }).click();
  await expect(page).toHaveURL(/\/look$/, { timeout: 30_000 });
  await page.getByRole("button", { name: "Use Sticker" }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
  await page.goto("/pocket");
  // The opening needs confirmations: mine for it here, so a spec that never starts its own miner
  // doesn't depend on another spec's miner happening to run at the same time.
  const stopMining = startMining();
  try {
    if (onTestnet) await fillFromQaWallet(page);
    else await page.getByRole("button", { name: "Open my pocket" }).click();
    await expect(page.getByTestId("balance")).toBeVisible({ timeout: onTestnet ? 900_000 : 180_000 });
  } finally {
    await stopMining();
  }
  return { page, handle };
}

/** Testnet: fill a new pocket with 500 CKB from a QA wallet (one approval). */
async function fillFromQaWallet(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^500 CKB(\s|$)/ }).click();
  await page.getByRole("button", { name: "Use a QA test wallet (testnet)" }).click();
  await expect(page.getByTestId("wallet-connected")).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await page.getByRole("button", { name: "Approve in the test wallet" }).click({ timeout: 600_000 });
}


/**
 * Mine one block every second until stopped, so channels open and close without waiting. Single
 * blocks only: openings and closings need confirmations, not epochs, and mining whole epochs for
 * hours overflowed the dev chain (block_assembler "Overflow" at block 1,910,813 on 5 Dec).
 */
export function startMining(): () => Promise<void> {
  if (onTestnet) return async () => undefined;
  let mining = true;
  const loop = (async () => { while (mining) { await rpc(env.CKB_RPC_URL!, "generate_block", []).catch(() => undefined); await new Promise((r) => setTimeout(r, 1000)); } })();
  return async () => { mining = false; await loop; };
}

/** The creator adds a tip jar from her home and puts it on her page with the default amounts. */
export async function addTipJar(page: Page, edit?: (page: Page) => Promise<void>): Promise<void> {
  const back = page.url();
  await page.goto("/home/add");
  await page.getByRole("button", { name: /Tip jar/ }).click();
  await expect(page.getByRole("heading", { name: "Tip jar" })).toBeVisible();
  if (edit) await edit(page);
  await page.getByRole("button", { name: /Save and put it on my page|Save tip jar/ }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
  await page.goto(back);
  // Leaving the pocket screen stops the pocket; reopen it so it keeps receiving.
  if (back.endsWith("/pocket")) {
    await page.getByRole("button", { name: "Open my pocket" }).click();
    await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
  }
}

/** Sign up with a passkey and pick a look, without opening a pocket. */
export async function signUp(context: BrowserContext, label: string, errors: string[], look: "Sticker" | "Mochi" | "Notebook" = "Sticker"): Promise<{ page: Page; handle: string }> {
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${label}: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });
  const handle = `${label}${Date.now().toString(36)}`;
  await page.goto("/start");
  await page.getByLabel("Claim your link").fill(handle);
  await page.getByRole("button", { name: `Claim mytsunagu.online/${handle}` }).click();
  await page.getByRole("button", { name: "Make my passkey" }).click();
  await expect(page).toHaveURL(/\/look$/, { timeout: 30_000 });
  await page.getByRole("radio", { name: look }).click();
  await page.getByRole("button", { name: `Use ${look}` }).click();
  await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 });
  return { page, handle };
}

/** A creator's blocks in page order, read from the database (the app has no list endpoint for them). */
export async function creatorBlocks(handle: string): Promise<Array<{ id: string; type: string }>> {
  const db = new pg.Client({ connectionString: env.DATABASE_URL });
  await db.connect();
  try {
    return (await db.query<{ id: string; type: string }>("select b.id, b.type::text as type from blocks b join users u on u.id = b.user_id where u.handle = $1 order by b.position, b.created_at", [handle])).rows;
  } finally {
    await db.end();
  }
}

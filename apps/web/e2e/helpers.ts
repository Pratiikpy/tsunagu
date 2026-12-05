import { expect, type BrowserContext, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/** Shared helpers for the dev-chain tests: hub and chain reads, and a signed-up person with a pocket. */
export const env = Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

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
  await page.getByRole("button", { name: `Claim tsunagu/${handle}` }).click();
  await page.getByRole("button", { name: "Make my key" }).click();
  await expect(page).toHaveURL(/\/look$/);
  await page.getByRole("button", { name: "Use Sticker" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.goto("/pocket");
  await page.getByRole("button", { name: "Open my pocket" }).click();
  await expect(page.getByTestId("balance")).toBeVisible({ timeout: 180_000 });
  return { page, handle };
}


/**
 * Mine one block every second until stopped, so channels open and close without waiting. Single
 * blocks only: openings and closings need confirmations, not epochs, and mining whole epochs for
 * hours overflowed the dev chain (block_assembler "Overflow" at block 1,910,813 on 5 Dec).
 */
export function startMining(): () => Promise<void> {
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
  await expect(page).toHaveURL(/\/home$/);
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
  await page.getByRole("button", { name: `Claim tsunagu/${handle}` }).click();
  await page.getByRole("button", { name: "Make my key" }).click();
  await expect(page).toHaveURL(/\/look$/);
  await page.getByRole("radio", { name: look }).click();
  await page.getByRole("button", { name: `Use ${look}` }).click();
  await expect(page).toHaveURL(/\/home$/);
  return { page, handle };
}

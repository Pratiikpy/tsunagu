import { expect, type Page } from "@playwright/test";
import { env, rpc } from "./helpers";

/** Add RUSD from the pocket screen (the dev funder is the wallet) and wait until it can be spent. */
export async function addRusd(page: Page, amount: string): Promise<string> {
  await page.getByTestId("rusd-panel").getByRole("button", { name: amount, exact: true }).click();
  await expect(page.getByTestId("rusd-ckb-note")).toContainText("fee reserve");
  await page.getByTestId("add-rusd").click();
  await expect(page.getByTestId("rusd-balance")).toHaveText(amount, { timeout: 300_000 });
  return (await page.getByTestId("rusd-balance").getAttribute("data-channel-id"))!;
}

/** Token base units of the dev XUDT ("RUSD" here) held under `lock`, from the chain's indexer. */
export async function tokensAt(lock: unknown): Promise<bigint> {
  const token = JSON.parse(env.RUSD_TYPE_SCRIPT!) as unknown;
  const res = (await rpc(env.CKB_RPC_URL!, "get_cells", [{ script: lock, script_type: "lock", filter: { script: token } }, "asc", "0x64"])) as { objects: Array<{ output_data: string }> };
  let total = 0n;
  for (const o of res.objects) {
    const hex = o.output_data.slice(2, 34);
    let v = 0n;
    for (let i = 30; i >= 0; i -= 2) v = (v << 8n) | BigInt(parseInt(hex.slice(i, i + 2), 16));
    total += v;
  }
  return total;
}


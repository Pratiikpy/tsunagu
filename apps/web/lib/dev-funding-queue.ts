import "server-only";

/**
 * Development chain only: one pocket opening at a time.
 *
 * On the dev chain every pocket is funded from the same fixture wallet. When two openings overlap,
 * the hub builds both funding transactions from the same live cell; one is committed and the other
 * fails with "Funding input spent by another committed transaction", and the pocket shows "The
 * network didn't accept the setup" (seen in the ten-fan load test, 5 Dec; hub log). On testnet each
 * person funds from their own wallet, so this queue does not exist there.
 *
 * An opening takes the slot when it asks for the funding lock (GET /api/dev/funding, the first step
 * of opening). The slot is released once the inputs of the transaction it had signed are spent on
 * chain, or after SLOT_TIMEOUT_MS if the opening stalls or never asks for a signature.
 */

const SLOT_TIMEOUT_MS = 90_000;
const POLL_MS = 1_000;

type OutPoint = { tx_hash: string; index: string };

let tail: Promise<void> = Promise.resolve();
let current: { signed: (inputs: OutPoint[]) => void } | null = null;

async function rpc(method: string, params: unknown[]): Promise<unknown> {
  const r = await fetch(process.env.CKB_RPC_URL as string, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return ((await r.json()) as { result?: unknown }).result;
}

async function allSpent(inputs: OutPoint[]): Promise<boolean> {
  for (const out_point of inputs) {
    const r = (await rpc("get_live_cell", [out_point, false])) as { status?: string } | undefined;
    if (r?.status === "live") return false;
  }
  return true;
}

async function holdSlot(signedInputs: Promise<OutPoint[] | null>): Promise<void> {
  const deadline = Date.now() + SLOT_TIMEOUT_MS;
  const inputs = await Promise.race([signedInputs, new Promise<null>((r) => setTimeout(() => r(null), SLOT_TIMEOUT_MS))]);
  if (!inputs) return;
  // A transaction whose inputs can't be read gets a fixed pause instead of none.
  if (inputs.length === 0) { await new Promise((r) => setTimeout(r, 20_000)); return; }
  while (Date.now() < deadline) {
    if (await allSpent(inputs).catch(() => false)) return;
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

/** Wait for the previous opening to land on chain, then take the slot for this one. */
export async function takeOpeningSlot(): Promise<void> {
  const previous = tail;
  let release!: () => void;
  tail = new Promise<void>((r) => { release = r; });
  await previous;
  let signed!: (inputs: OutPoint[]) => void;
  const signedInputs = new Promise<OutPoint[]>((r) => { signed = r; });
  current = { signed };
  void holdSlot(signedInputs).finally(() => {
    if (current?.signed === signed) current = null;
    release();
  });
}

/** Record the inputs of the funding transaction just signed for the opening holding the slot. */
export function openingSigned(signedTx: unknown): void {
  const inputs = ((signedTx as { inputs?: Array<{ previous_output?: OutPoint }> } | null)?.inputs ?? [])
    .map((i) => i.previous_output)
    .filter((o): o is OutPoint => !!o);
  current?.signed(inputs);
}

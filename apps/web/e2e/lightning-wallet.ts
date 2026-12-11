import { readFileSync } from "node:fs";
import https from "node:https";
import { env } from "./helpers";

/**
 * The dev chain's Lightning payer for the Lightning specs: the regtest LND node "fan" from the CCH
 * spike (the CCH spike's regtest setup), and the CCH node's own LND "ingrid", driven
 * over their REST APIs on localhost. It used to shell into WSL for every call (`lightning-payer.sh`),
 * and `wsl.exe` stops answering under memory pressure (Wsl/Service/0x8007274c) while the nodes keep
 * running; one HTTPS call per step doesn't depend on it.
 *
 * The macaroons are read once from the folder named by LND_MACAROON_DIR, which holds one
 * `<node>/data/chain/bitcoin/regtest/admin.macaroon` per node.
 */
const MACAROONS = env.LND_MACAROON_DIR;
const PORT = { fan: 8281, ingrid: 8280 } as const;
type Node = keyof typeof PORT;

const macaroons = new Map<Node, string>();
function macaroon(node: Node): string {
  let m = macaroons.get(node);
  if (!m) {
    if (!MACAROONS) throw new Error("Set LND_MACAROON_DIR to the regtest LND nodes' folder to run the Lightning specs");
    m = readFileSync(`${MACAROONS}/${node}/data/chain/bitcoin/regtest/admin.macaroon`).toString("hex");
    macaroons.set(node, m);
  }
  return m;
}

type Json = Record<string, unknown>;

function lnd(node: Node, method: "GET" | "POST", path: string, body?: Json): Promise<Json> {
  return new Promise((res, rej) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const r = https.request({
      host: "127.0.0.1", port: PORT[node], path, method, rejectUnauthorized: false,
      headers: { "Grpc-Metadata-macaroon": macaroon(node), ...(data ? { "content-type": "application/json", "content-length": Buffer.byteLength(data) } : {}) },
    }, (resp) => {
      let out = "";
      resp.on("data", (d: Buffer) => { out += d.toString(); });
      resp.on("end", () => { try { res(JSON.parse(out) as Json); } catch { res({ raw: out, http: resp.statusCode }); } });
    });
    r.on("error", rej);
    // A payment held by the CCH (the creator away) keeps this request open until it settles or is cancelled.
    r.setTimeout(0);
    if (data) r.write(data);
    r.end();
  });
}

const hex = (h: string) => h.replace(/^0x/, "");
const b64hex = (b: unknown) => (typeof b === "string" ? Buffer.from(b, "base64").toString("hex") : "");

export interface PayOutcome { status: "SUCCEEDED" | "FAILED"; value_sat?: number; fee_sat?: number; payment_hash?: string; failure_reason?: string }

function outcome(r: Json): PayOutcome {
  const preimage = b64hex(r.payment_preimage);
  if (r.payment_error || r.code || r.message || !preimage || preimage === "0".repeat(64)) {
    return { status: "FAILED", failure_reason: String(r.payment_error || r.message || JSON.stringify(r).slice(0, 200)) };
  }
  const route = (r.payment_route ?? {}) as { total_amt?: string; total_fees?: string };
  const total = Number(route.total_amt ?? 0);
  const fee = Number(route.total_fees ?? 0);
  return { status: "SUCCEEDED", value_sat: total - fee, fee_sat: fee, payment_hash: b64hex(r.payment_hash) };
}

/** Pay an invoice as a wallet would (its own amount); resolves when it settles or fails. */
export async function payInWallet(bolt11: string): Promise<PayOutcome> {
  return outcome(await lnd("fan", "POST", "/v1/channels/transactions", { payment_request: bolt11 }));
}

/** The fan wallet's spendable sats in its channels. */
export async function fanSats(): Promise<bigint> {
  const c = (await lnd("fan", "GET", "/v1/channels")) as { channels?: Array<{ local_balance: string }> };
  return (c.channels ?? []).reduce((s, x) => s + BigInt(x.local_balance), 0n);
}

/** The CCH's hold invoice for a payment hash, on its own LND. */
export async function holdInvoice(hash: string): Promise<{ state: string }> {
  return (await lnd("ingrid", "GET", `/v1/invoice/${hex(hash)}`)) as { state: string };
}

/** A Lightning invoice from the fan's wallet (a creator's take-out destination). */
export async function fanInvoice(sats: bigint): Promise<{ payment_request: string; r_hash: string }> {
  const i = (await lnd("fan", "POST", "/v1/invoices", { value: sats.toString(), memo: "tsunagu take-out (e2e)" })) as { payment_request: string; r_hash: string };
  return { payment_request: i.payment_request, r_hash: b64hex(i.r_hash) };
}

/** The state of one of the fan wallet's own invoices. */
export async function fanInvoiceState(hash: string): Promise<{ state: string }> {
  return (await lnd("fan", "GET", `/v1/invoice/${hex(hash)}`)) as { state: string };
}

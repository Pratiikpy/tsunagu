/**
 * QA area D, D-1: a held payment arriving after the creator's pocket refunded a hold, or after a
 * reload, must still be accepted, and confirming an order must not stop on it. The scripted signer
 * keeps the two rules of the real one (packages/pocket/rust/sdk: commitment.rs `authorize`,
 * signer.rs `authorize_invoice`) that the runtime used to trip over:
 * - a payment's authorization can't be replaced with other terms ("cannot be replaced");
 * - an invoice authorization's preimage must hash, with the named algorithm, to the payment hash;
 * and refuses any status round while an incoming TLC has no authorization, as the real one does.
 */
import { describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { installHost } from "../src/host.js";
import { kitKeyFromPrf } from "../src/kit.js";
import { Pocket, type PocketApi, type RequestTerms, type WasmModule, type WasmWallet } from "../src/runtime.js";
import type { SignerStore } from "../src/idb-store.js";

const CH = `0x${"c1".repeat(32)}`;
const DEADLINE = Date.now() + 3 * 86_400_000;
const utf8 = (s: string) => [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = (hex: string) => `0x${createHash("sha256").update(Buffer.from(hex.slice(2), "hex")).digest("hex")}`;
const secret = (n: number) => `0x${n.toString(16).padStart(2, "0").repeat(32)}`;

function memoryStore(): SignerStore {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    insertIfAbsent: async (k, v) => (m.has(k) ? false : (m.set(k, v), true)),
    compareAndSwap: async (k, e, v) => ((m.get(k) ?? null) === e ? (m.set(k, v), true) : false),
    put: async (k, v) => { m.set(k, v); },
    delete: async (k) => { m.delete(k); },
    dump: async () => [...m.entries()],
    close: () => undefined,
  };
}

type Tlc = { amount: string; payment_hash: string; status: { Inbound?: string; Outbound?: string } };

/** The signer's durable state, shared by every session of the same pocket (a reload opens it again). */
interface SignerState { auths: Map<string, string>; resolved: Map<string, "fulfil" | "cancel"> }

function world(signer: SignerState) {
  const hub = { tlcs: [] as Tlc[], terms: new Map<string, RequestTerms>(), settled: new Set<string>(), rounds: 0, refusals: [] as string[] };
  const refuse = (m: string) => { hub.refusals.push(m); throw new Error(`commitment validation: ${m}`); };
  const authorize = (termsJson: string) => {
    const t = JSON.parse(termsJson) as { payment_hash: string };
    const before = signer.auths.get(t.payment_hash);
    if (before !== undefined && before !== termsJson) refuse("payment authorization cannot be replaced");
    signer.auths.set(t.payment_hash, termsJson);
  };
  const wallet = {
    tenantId: () => "tenant",
    tenantToken: () => "token",
    rootSecretHex: () => "11".repeat(32),
    sessionStateJson: () => "{}",
    async handleChannelStatus() {
      const missing = hub.tlcs.find((t) => t.status.Inbound && !signer.auths.has(t.payment_hash));
      if (missing) refuse("TLC has no local payment authorization");
      hub.rounds++;
      // A settled payment leaves the channel once the pocket signs the round that removes it.
      hub.tlcs = hub.tlcs.filter((t) => !hub.settled.has(t.payment_hash) && !(signer.resolved.get(t.payment_hash) === "cancel" && t.status.Inbound === "Committed"));
      // A payment the pocket authorized is committed by the round it signs.
      hub.tlcs = hub.tlcs.map((t) => (t.status.Inbound === "RemoteAnnounced" ? { ...t, status: { Inbound: "Committed" } } : t));
      return JSON.stringify({ outcome: "idle" });
    },
    async authorizeInvoice(_c: string, termsJson: string, preimage: string) {
      const t = JSON.parse(termsJson) as { payment_hash: string; hash_algorithm: string; inbound: boolean };
      // Only sha256 is modelled: a hold's hash is the fan's sha256, and `ckb_hash` of it never matches.
      if (!t.inbound || t.hash_algorithm !== "sha256" || sha256(preimage) !== t.payment_hash) refuse("invoice direction or preimage does not match authorization");
      authorize(termsJson);
    },
    async authorizeHoldInvoice(_c: string, termsJson: string) { authorize(termsJson); },
    async authorizeCancellation(_c: string, hash: string) { signer.resolved.set(hash, "cancel"); },
    async authorizePreimageRelease(_c: string, hash: string, preimage: string) {
      if (!signer.auths.has(hash) || sha256(preimage) !== hash) refuse("unknown payment");
      signer.resolved.set(hash, "fulfil");
      return "{}";
    },
    exportRecoveryKit: async () => "{\"v\":1}",
  } as unknown as WasmWallet;
  const wasm = {
    TsunaguWallet: { openDurable: async () => wallet },
    CreatorPledgeKey: {
      fromRoot: () => ({ publicKey: () => "", free: () => undefined, open: (pledge: string) => JSON.stringify({ outcome: "preimage", preimage: (JSON.parse(pledge) as { secret: string }).secret }) }),
    },
  } as unknown as WasmModule;
  const api: PocketApi = {
    async tenant(method, params) {
      const p = params[0] as { payment_hash?: string };
      if (method === "list_channels") return { channels: [{ channel_id: CH, local_balance: "0x0", remote_balance: "0x0", offered_tlc_balance: "0x0", received_tlc_balance: "0x0", pending_tlcs: hub.tlcs, state: { state_name: "ChannelReady" } }] };
      if (method === "get_channel_signing_status") return { status: {} };
      if (method === "settle_invoice" && p.payment_hash) hub.settled.add(p.payment_hash);
      if (method === "get_invoice") return { status: "Received" };
      return {};
    },
    ckb: async () => null,
    register: async () => ({}),
    saveKit: async () => undefined,
    contracts: async () => ({ fundingLock: new Uint8Array(), commitmentLock: new Uint8Array() }),
    uploadHashes: async () => undefined,
    unusedHashes: async () => 100,
    requestTerms: async (h) => hub.terms.get(h) ?? null,
  };
  return { hub, wasm, api };
}

/** A pocket session: what a page opens with the pocket's saved state (a reload is a new session). */
async function session(signer: SignerState) {
  const w = world(signer);
  const meta = memoryStore();
  installHost(w.api, memoryStore());
  await meta.put(utf8("root"), utf8("11".repeat(32)));
  await meta.put(utf8("state"), utf8("{}"));
  await meta.put(utf8("channel"), utf8(CH));
  const pocket = await Pocket.open(w.wasm, w.api, meta, { lspNodeId: "02aa", platformFeeBasisPoints: 100, chain: "dev", kitKey: await kitKeyFromPrf(new Uint8Array(32).fill(3)) });
  return { ...w, pocket: pocket as Pocket };
}

/** A fan's held payment on the fan's own sha256 hash, as the join route records it. */
function hold(hub: ReturnType<typeof world>["hub"], n: number, status: string): string {
  const hash = sha256(secret(n));
  hub.terms.set(hash, { amount: "0x3b023380", kind: "hold", hashAlgorithm: "sha256", deadlineMs: DEADLINE });
  hub.tlcs.push({ amount: "0x3b023380", payment_hash: hash, status: { Inbound: status } });
  return hash;
}

/** Sign rounds, as the serving loop does, until nothing arriving is left unauthorized. */
async function serveRounds(pocket: Pocket, rounds = 4) {
  for (let i = 0; i < rounds; i++) await pocket.pump();
}

describe("a creator's pocket accepts every hold that arrives", () => {
  test("after it gave a hold back earlier (D-1: stuck 6 of 6)", async () => {
    const signer: SignerState = { auths: new Map(), resolved: new Map() };
    const { hub, pocket } = await session(signer);
    const first = hold(hub, 1, "RemoteAnnounced");
    await serveRounds(pocket);
    expect(signer.auths.has(first)).toBe(true);
    // Close early: the hold is given back, and the hub keeps listing it as removed for a while.
    await pocket.cancelHold(first).catch(() => undefined);
    hub.tlcs.push({ amount: "0x3b023380", payment_hash: first, status: { Inbound: "LocalRemoved" } });
    const next = hold(hub, 2, "RemoteAnnounced");
    await serveRounds(pocket);
    expect(signer.auths.has(next)).toBe(true);
    expect(hub.tlcs.find((t) => t.payment_hash === next)?.status.Inbound).toBe("Committed");
  });

  test("after a reload, with a hold taken in the earlier session still in the channel", async () => {
    const signer: SignerState = { auths: new Map(), resolved: new Map() };
    const before = await session(signer);
    const old = hold(before.hub, 3, "RemoteAnnounced");
    await serveRounds(before.pocket);
    const { hub, pocket } = await session(signer);
    hub.terms.set(old, before.hub.terms.get(old) as RequestTerms);
    hub.tlcs.push({ amount: "0x3b023380", payment_hash: old, status: { Inbound: "Committed" } });
    const next = hold(hub, 4, "RemoteAnnounced");
    await serveRounds(pocket);
    expect(signer.auths.has(next)).toBe(true);
    expect(hub.tlcs.every((t) => t.status.Inbound === "Committed")).toBe(true);
  });

  test("confirming an order settles while another hold is arriving (D-1: Confirm failed)", async () => {
    const signer: SignerState = { auths: new Map(), resolved: new Map() };
    const { hub, pocket } = await session(signer);
    const held = hold(hub, 5, "RemoteAnnounced");
    await serveRounds(pocket);
    const arriving = hold(hub, 6, "RemoteAnnounced");
    const out = await pocket.settleHolds([{ paymentHash: held, pledge: { secret: secret(5) } }], {});
    expect(out).toEqual([{ paymentHash: held, outcome: "settled" }]);
    expect(hub.refusals).not.toContain("invoice direction or preimage does not match authorization");
    expect(hub.tlcs.map((t) => t.payment_hash)).toEqual([arriving]);
    expect(signer.auths.has(arriving)).toBe(true);
  });

  test("a hold whose terms the server can't be asked for now is left for the next round, not refunded", async () => {
    const signer: SignerState = { auths: new Map(), resolved: new Map() };
    const { hub, pocket, api } = await session(signer);
    const h = hold(hub, 7, "RemoteAnnounced");
    const real = api.requestTerms;
    api.requestTerms = async () => { throw new TypeError("Failed to fetch"); };
    await serveRounds(pocket, 1);
    expect(signer.auths.has(h)).toBe(false);
    api.requestTerms = real;
    await serveRounds(pocket);
    expect(JSON.parse(signer.auths.get(h) as string).hash_algorithm).toBe("sha256");
  });
});

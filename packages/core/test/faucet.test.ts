import { describe, expect, test } from "vitest";
import { claimFaucet, FAUCET_API } from "../src/index.js";

const ADDRESS = "ckt1qrfrwcdnvssswdwpn3s9v8fp87emat306ctjwsm3nmlkjg8qyza2cqgqq8xugxpmlr3xxy5xmerrc7spp5uz68t3fc5rkank";

function answering(status: number, body: unknown): { fetchFn: typeof fetch; calls: Array<{ url: string; init: RequestInit }> } {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

describe("claimFaucet", () => {
  test("posts the claim as the faucet's own page does, and returns its id", async () => {
    // The answer recorded from the live faucet on 9 Dec 2026.
    const { fetchFn, calls } = answering(200, { data: { id: "708872", type: "claimEvent", attributes: { addressHash: ADDRESS, status: "pending", txHash: null, capacity: "10000.0" } } });
    expect(await claimFaucet(ADDRESS, fetchFn)).toEqual({ ok: true, claimId: "708872" });
    expect(calls[0]!.url).toBe(`${FAUCET_API}/claim_events`);
    expect(calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ claim_event: { address_hash: ADDRESS, amount: "10000" } });
  });

  test("an invalid address (the faucet's real 422) becomes our sentence", async () => {
    const { fetchFn } = answering(422, { errors: [{ status: 422, title: "Unprocessable Entity", detail: "Address is invalid.", source: { pointer: "/data/attributes/address_hash" } }] });
    const r = await claimFaucet("ckt1bad", fetchFn);
    expect(r).toMatchObject({ ok: false, reason: "invalid-address" });
    if (!r.ok) expect(r.message).not.toMatch(/Unprocessable|pointer/);
  });

  test("the monthly limit is named with what to do instead", async () => {
    const { fetchFn } = answering(422, { errors: [{ detail: "The CKB received at this address has reached 300,000 CKB for this month. Please retry next month." }] });
    const r = await claimFaucet(ADDRESS, fetchFn);
    expect(r).toMatchObject({ ok: false, reason: "monthly-limit" });
  });

  test("a server error, rate limit, network failure or odd answer never throws", async () => {
    expect(await claimFaucet(ADDRESS, answering(503, "Service Unavailable").fetchFn)).toMatchObject({ ok: false, reason: "unreachable" });
    expect(await claimFaucet(ADDRESS, answering(429, {}).fetchFn)).toMatchObject({ ok: false, reason: "refused" });
    expect(await claimFaucet(ADDRESS, answering(200, { nothing: true }).fetchFn)).toMatchObject({ ok: false, reason: "unreachable" });
    expect(await claimFaucet(ADDRESS, answering(422, { errors: [{ detail: "Params amount is not valid." }] }).fetchFn)).toMatchObject({ ok: false, reason: "refused" });
    const down = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
    expect(await claimFaucet(ADDRESS, down)).toMatchObject({ ok: false, reason: "unreachable" });
  });
});

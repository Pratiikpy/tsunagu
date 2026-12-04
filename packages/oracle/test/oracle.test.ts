import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createOracle, OracleError } from "../src/index.js";

const BIN = join(__dirname, "../../pocket/rust/target/release", process.platform === "win32" ? "tsunagu-oracle.exe" : "tsunagu-oracle");
const SECRET = "11".repeat(32);
let dir: string;
let state: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "oracle-"));
  state = join(dir, "state");
  execFileSync(BIN, ["init", state], { env: { ...process.env, TSUNAGU_ORACLE_SECRET: SECRET } });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("oracle client", () => {
  test("precommits once per statement and signs only that statement", async () => {
    const o = createOracle({ bin: BIN, state, secret: SECRET });
    expect(await o.pubkey()).toMatch(/^0[23][0-9a-f]{64}$/);
    const st = { campaign_id: "c-1", target: 3, deadline_ms: 1_900_000_000_000 };
    const r = await o.precommit(st);
    expect(await o.precommit(st)).toBe(r);
    const att = await o.sign(st, r);
    expect(att.nonce).toBe(r);
    expect(att.s).toMatch(/^[0-9a-f]{64}$/);
    await expect(o.sign({ ...st, target: 2 }, r)).rejects.toThrow(/already bound to a different statement/);
  });
  test("a wrong secret is refused with a readable error", async () => {
    const o = createOracle({ bin: BIN, state, secret: "22".repeat(32) });
    await expect(o.pubkey()).rejects.toBeInstanceOf(OracleError);
    await expect(o.pubkey()).rejects.toThrow(/cannot be decrypted/);
  });
});

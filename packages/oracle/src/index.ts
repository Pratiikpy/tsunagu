/**
 * Client for Tsunagu's oracle (ADR-5): the native `tsunagu-oracle` binary, which keeps the oracle
 * key and its nonce bindings in an encrypted, locked state file. The key never enters this process.
 */
import { execFile } from "node:child_process";

/** The statement the oracle signs when a group order fills: this order, this target, this deadline. */
export interface Statement {
  campaign_id: string;
  target: number;
  deadline_ms: number;
}

/** The oracle's signature on a statement, as the pocket's `CreatorPledgeKey.open` expects it. */
export interface Attestation {
  nonce: string;
  s: string;
}

export interface OracleConfig {
  /** Path to the `tsunagu-oracle` executable. */
  bin: string;
  /** Path to its encrypted state file. */
  state: string;
  /** 32-byte hex secret that seals the state (`TSUNAGU_ORACLE_SECRET`). */
  secret: string;
  timeoutMs?: number;
}

export class OracleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OracleError";
  }
}

export function createOracle(config: OracleConfig) {
  function run(args: string[]): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(config.bin, args, { env: { ...process.env, TSUNAGU_ORACLE_SECRET: config.secret }, timeout: config.timeoutMs ?? 15_000, windowsHide: true },
        (error, stdout, stderr) => {
          if (error) reject(new OracleError((stderr || error.message).trim().replace(/^error: /, "")));
          else resolve(stdout.trim());
        });
    });
  }
  const statementJson = (s: Statement) => JSON.stringify({ campaign_id: s.campaign_id, target: s.target, deadline_ms: s.deadline_ms });
  return {
    /** The oracle's public key O (compressed, hex). */
    pubkey: () => run(["pubkey", config.state]),
    /** Pre-commit (or read back) the nonce point R for a statement. Idempotent. */
    precommit: (s: Statement) => run(["precommit", config.state, statementJson(s)]),
    /** Sign a statement with its pre-committed nonce. Refuses any other statement for that nonce. */
    sign: async (s: Statement, nonce: string): Promise<Attestation> => JSON.parse(await run(["sign", config.state, statementJson(s), nonce])) as Attestation,
    /** Check a blame proof that a fan's pledge did not open to its hash. */
    verifyBlame: async (proof: unknown): Promise<boolean> => (await run(["verify-blame", config.state, JSON.stringify(proof)])) === "true",
  };
}

export type Oracle = ReturnType<typeof createOracle>;

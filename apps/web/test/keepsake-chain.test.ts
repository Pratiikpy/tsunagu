import { ccc } from "@ckb-ccc/core";
import { packRawSporeData } from "@ckb-ccc/spore/advanced";
import { describe, expect, it } from "vitest";
import { encodeKeepsakeContent, keepsakeCapacity, keepsakeChallengeMessage, KEEPSAKE_CONTENT_TYPE } from "@tsunagu/core";
import { checkHolderTx, checkMintTx, lockFromSignature, PROXY_CELL_DATA, publicScripts, type MintExpectation } from "../lib/keepsake-chain";

const client = ccc.ClientPublicTestnet.open({ urls: ["http://127.0.0.1:1"] }).value;
const key = (n: number) => `0x${n.toString(16).padStart(64, "0")}`;
const buyer = new ccc.SignerCkbPrivateKey(client, key(11));
const issuer = new ccc.SignerCkbPrivateKey(client, key(22));
const other = new ccc.SignerCkbPrivateKey(client, key(33));
const lockOf = async (s: ccc.SignerCkbPrivateKey) => (await s.getRecommendedAddressObj()).script;
const CKB = 100_000_000n;
const hash = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as ccc.Hex;
const scripts = publicScripts("testnet");

describe("holder signatures", () => {
  const message = keepsakeChallengeMessage({ keepsakeId: "0193a0c4-0000-7000-8000-000000000001", sporeId: `0x${"11".repeat(32)}`, nonce: "n0nce-n0nce-n0nce-n0nce", expiresAt: new Date("2026-12-09T10:05:00.000Z") });

  it("verifies a CKB key's signature and names the lock it holds with", async () => {
    const sig = await buyer.signMessage(message);
    expect(await ccc.Signer.verifyMessage(message, sig)).toBe(true);
    const r = await lockFromSignature(client, sig, null);
    expect("lock" in r && r.lock.eq(await lockOf(buyer))).toBe(true);
  });

  it("refuses a signature over a different challenge, and never names another wallet's lock", async () => {
    const sig = await buyer.signMessage(message);
    expect(await ccc.Signer.verifyMessage(message.replace("n0nce-n0nce", "other-n0nce"), sig)).toBe(false);
    const r = await lockFromSignature(client, await other.signMessage(message), null);
    expect("lock" in r && r.lock.eq(await lockOf(buyer))).toBe(false);
  });

  it("refuses a JoyID sub key and a JoyID key whose address doesn't match", async () => {
    const sub = new ccc.Signature("0x00", JSON.stringify({ publicKey: "ab".repeat(64), keyType: "sub_key" }), ccc.SignerSignType.JoyId);
    expect(await lockFromSignature(client, sub, null)).toEqual({ problem: "Sign with your JoyID account's main passkey." });
    const main = new ccc.Signature("0x00", JSON.stringify({ publicKey: "ab".repeat(64), keyType: "main_key" }), ccc.SignerSignType.JoyId);
    expect(await lockFromSignature(client, main, await lockOf(buyer))).toEqual({ problem: "Your JoyID signature doesn't match your wallet's address." });
    const evm = new ccc.Signature("0x00", "0x00", ccc.SignerSignType.EvmPersonal);
    expect("problem" in (await lockFromSignature(client, evm, null))).toBe(true);
  });
});

/** A fake chain: the cells a transaction spends, as the server's reader would find them live. */
function chain(cells: ccc.Cell[]) {
  return async (o: ccc.OutPoint) => cells.find((c) => c.outPoint.eq(o));
}
const cell = (txHash: ccc.Hex, index: number, lock: ccc.Script, capacity: bigint, data: ccc.Hex = "0x", type?: ccc.ScriptLike) =>
  ccc.Cell.from({ outPoint: { txHash, index }, cellOutput: { lock, capacity, type }, outputData: data });

async function mintFixture() {
  const buyerLock = await lockOf(buyer);
  const issuerLock = await lockOf(issuer);
  const content = encodeKeepsakeContent({ kind: "unlock", paidAt: new Date("2026-12-09T10:00:00Z"), asset: "ckb", amount: 3n * CKB, paymentHash: `0x${"ab".repeat(32)}`, itemHash: `0x${"cd".repeat(32)}`, slug: "Ab3_-x9QzK1w" });
  const clusterId = `0x${"77".repeat(32)}`;
  const sporeData = ccc.hexFrom(packRawSporeData({ contentType: KEEPSAKE_CONTENT_TYPE, content, clusterId }));
  const capacity = keepsakeCapacity(20, content.length);
  const buyerCell = cell(hash(1), 0, buyerLock, 1000n * CKB);
  const proxy = cell(hash(2), 3, issuerLock, 70n * CKB, PROXY_CELL_DATA);
  const id = ccc.hashTypeId({ previousOutput: buyerCell.outPoint }, 0);
  const fee = 2_000n;
  const tx = ccc.Transaction.from({
    inputs: [{ previousOutput: buyerCell.outPoint }, { previousOutput: proxy.outPoint }],
    outputs: [
      { lock: buyerLock, capacity, type: { codeHash: scripts.spore.codeHash, hashType: scripts.spore.hashType, args: id } },
      { lock: issuerLock, capacity: 70n * CKB },
      { lock: buyerLock, capacity: 1000n * CKB - capacity - fee },
    ],
    outputsData: [sporeData, PROXY_CELL_DATA, "0x"],
  });
  const expect: MintExpectation = { proxyOutPoint: `${hash(2)}:3`, issuerLock, buyerLock, spore: scripts.spore, cluster: scripts.cluster, sporeData, capacity };
  return { tx, expect, read: chain([buyerCell, proxy]), id, buyerLock, issuerLock, capacity };
}

describe("mint checks before the issuer co-signs", () => {
  it("accepts the receipt's own mint and names its Spore", async () => {
    const f = await mintFixture();
    expect(await checkMintTx(f.tx, f.expect, f.read)).toEqual({ sporeId: f.id });
  });

  it("locks about 303 CKB for a compact unlock receipt under a CKB key", async () => {
    const f = await mintFixture();
    expect(f.capacity).toBe(303n * CKB);
  });

  const refused = async (change: (tx: ccc.Transaction, f: Awaited<ReturnType<typeof mintFixture>>) => void | Promise<void>, why: RegExp, read?: (f: Awaited<ReturnType<typeof mintFixture>>) => (o: ccc.OutPoint) => Promise<ccc.Cell | undefined>) => {
    const f = await mintFixture();
    await change(f.tx, f);
    await expect(checkMintTx(f.tx, f.expect, read ? read(f) : f.read)).rejects.toThrow(why);
  };

  it("refuses a mint that keeps Tsunagu's cell", () => refused((tx) => { tx.outputs[1]!.lock = tx.outputs[2]!.lock; }, /give Tsunagu's cell back/));
  it("refuses a mint that shrinks Tsunagu's cell", () => refused((tx) => { tx.outputs[1]!.capacity -= 1n; tx.outputs[2]!.capacity += 1n; }, /give Tsunagu's cell back/));
  it("refuses a mint that uses another issuer cell than the one set aside", () => refused((_tx, f) => { f.expect.proxyOutPoint = `${hash(9)}:0`; }, /set aside/));
  it("refuses a mint whose content isn't this receipt", () => refused((tx) => { tx.outputsData[0] = ccc.hexFrom(packRawSporeData({ contentType: "application/json", content: "0x7b7d", clusterId: `0x${"77".repeat(32)}` })); }, /carry this receipt/));
  it("refuses a mint to another wallet", () => refused(async (tx) => { tx.outputs[0]!.lock = await lockOf(other); }, /your wallet/));
  it("refuses a mint locking a different amount than shown", () => refused((tx) => { tx.outputs[0]!.capacity += CKB; tx.outputs[2]!.capacity -= CKB; }, /CKB you were shown/));
  it("refuses a mint with a forged Spore id", () => refused((tx) => { tx.outputs[0]!.type!.args = `0x${"99".repeat(32)}`; }, /id is wrong/));
  it("refuses a mint that makes something more", () => refused((tx, f) => { tx.outputs.push(ccc.CellOutput.from({ lock: f.buyerLock, capacity: 0n, type: { codeHash: hash(5), hashType: "type", args: "0x" } })); tx.outputsData.push("0x"); }, /something else/));
  it("refuses a mint that moves the cluster", () => refused((tx, f) => { tx.outputs.push(ccc.CellOutput.from({ lock: f.buyerLock, capacity: 0n, type: { codeHash: scripts.cluster.codeHash, hashType: scripts.cluster.hashType, args: `0x${"77".repeat(32)}` } })); tx.outputsData.push("0x"); }, /cluster/));
  it("refuses a mint with an absurd fee", () => refused((tx) => { tx.outputs[2]!.capacity -= 10n * CKB; }, /fee/));
  it("refuses a mint spending a cell that is gone", () => refused(() => undefined, /already gone/, () => async () => undefined));
  it("refuses a mint spending one cell twice", () => refused((tx) => { tx.inputs.push(tx.inputs[0]!); }, /twice/));
});

describe("gift and melt checks before Tsunagu relays them", () => {
  async function held() {
    const holderLock = await lockOf(buyer);
    const type = ccc.Script.from({ codeHash: scripts.spore.codeHash, hashType: scripts.spore.hashType, args: `0x${"42".repeat(32)}` });
    const data = ccc.hexFrom(packRawSporeData({ contentType: KEEPSAKE_CONTENT_TYPE, content: "0x01", clusterId: `0x${"77".repeat(32)}` }));
    const spore = cell(hash(7), 0, holderLock, 303n * CKB, data, type);
    return { holderLock, type, data, spore, read: chain([spore, cell(hash(8), 0, holderLock, 100n * CKB)]) };
  }

  it("accepts a gift that passes the same keepsake on, fee from its margin", async () => {
    const h = await held();
    const to = await lockOf(other);
    const tx = ccc.Transaction.from({ inputs: [{ previousOutput: h.spore.outPoint }], outputs: [{ lock: to, capacity: 303n * CKB - 100_000n, type: h.type }], outputsData: [h.data] });
    expect((await checkHolderTx(tx, "gift", h.spore, h.read)).to?.eq(to)).toBe(true);
  });

  it("refuses a gift that changes the keepsake, keeps it, or empties it", async () => {
    const h = await held();
    const to = await lockOf(other);
    const changed = ccc.Transaction.from({ inputs: [{ previousOutput: h.spore.outPoint }], outputs: [{ lock: to, capacity: 303n * CKB - 100_000n, type: h.type }], outputsData: ["0x00"] });
    await expect(checkHolderTx(changed, "gift", h.spore, h.read)).rejects.toThrow(/not change/);
    const self = ccc.Transaction.from({ inputs: [{ previousOutput: h.spore.outPoint }], outputs: [{ lock: h.holderLock, capacity: 303n * CKB - 100_000n, type: h.type }], outputsData: [h.data] });
    await expect(checkHolderTx(self, "gift", h.spore, h.read)).rejects.toThrow(/already holds/);
    const thin = ccc.Transaction.from({ inputs: [{ previousOutput: h.spore.outPoint }, { previousOutput: { txHash: hash(8), index: 0 } }], outputs: [{ lock: to, capacity: 10n * CKB, type: h.type }, { lock: h.holderLock, capacity: 393n * CKB - 100_000n }], outputsData: [h.data, "0x"] });
    // CCC fills a too-small capacity up to the occupied size when it reads a transaction; set it after.
    thin.outputs[0]!.capacity = 10n * CKB;
    await expect(checkHolderTx(thin, "gift", h.spore, h.read)).rejects.toThrow(/less CKB than it does now/);
    await expect(checkHolderTx(changed, "melt", h.spore, h.read)).rejects.toThrow(/must not keep/);
  });

  it("accepts a melt that returns the CKB, and refuses one that spends another keepsake", async () => {
    const h = await held();
    const melt = ccc.Transaction.from({ inputs: [{ previousOutput: h.spore.outPoint }], outputs: [{ lock: h.holderLock, capacity: 303n * CKB - 1_000n }], outputsData: ["0x"] });
    expect(await checkHolderTx(melt, "melt", h.spore, h.read)).toEqual({ to: null });
    const notIt = ccc.Transaction.from({ inputs: [{ previousOutput: { txHash: hash(8), index: 0 } }], outputs: [{ lock: h.holderLock, capacity: 100n * CKB - 1_000n }], outputsData: ["0x"] });
    await expect(checkHolderTx(notIt, "melt", h.spore, h.read)).rejects.toThrow(/doesn't spend this keepsake/);
  });
});

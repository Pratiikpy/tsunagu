import { describe, expect, test } from "vitest";
import { reserveSweepRefusal, SIGHASH_ALL_CODE_HASH, sweepOutPoints, type SpentCell, type SweepTx } from "../src/reserve-sweep.js";

const reserve = { code_hash: SIGHASH_ALL_CODE_HASH, hash_type: "type", args: `0x${"ab".repeat(20)}` };
const home = { code_hash: "0xd23761b364210735c19c60561d213fb3beae2fd6172743719eff6920e020baac", hash_type: "type", args: `0x0001${"cd".repeat(20)}` };
const point = (i: number) => ({ previous_output: { tx_hash: `0x${String(i).padStart(64, "0")}`, index: "0x0" }, since: "0x0" });
const cell = (over: Partial<SpentCell> = {}): SpentCell => ({ lock: reserve, type: null, data: "0x", ...over });
const sweep = (n = 2, over: Partial<SweepTx> = {}): SweepTx => ({
  inputs: Array.from({ length: n }, (_, i) => point(i)), outputs: [{ capacity: "0x1", lock: home, type: null }], outputs_data: ["0x"],
  witnesses: Array.from({ length: n }, () => "0x"), cell_deps: [{ out_point: point(9).previous_output, dep_type: "dep_group" }], header_deps: [], ...over,
});

describe("the one transaction Tsunagu relays: a pocket's fee reserve going home (audit 06, L4)", () => {
  test("the pocket's own sweep passes", () => {
    expect(reserveSweepRefusal(sweep(2), [cell(), cell()])).toBeNull();
    expect(sweepOutPoints(sweep(2))).toHaveLength(2);
  });
  test("anything else is refused before the node sees it", () => {
    expect(reserveSweepRefusal(sweep(1, { outputs: [{ lock: home, type: null }, { lock: home, type: null }], outputs_data: ["0x", "0x"] }), [cell()])).toMatch(/one place/);
    expect(reserveSweepRefusal(sweep(1, { outputs: [{ lock: home, type: reserve }] }), [cell()])).toMatch(/type/);
    expect(reserveSweepRefusal(sweep(1, { outputs_data: ["0x01"] }), [cell()])).toMatch(/data/);
    expect(reserveSweepRefusal(sweep(1), [cell({ lock: home })])).toMatch(/fee reserve/);
    expect(reserveSweepRefusal(sweep(2), [cell(), cell({ lock: { ...reserve, args: `0x${"ef".repeat(20)}` } })])).toMatch(/different locks/);
    expect(reserveSweepRefusal(sweep(1), [cell({ type: home })])).toMatch(/typed cell/);
    expect(reserveSweepRefusal(sweep(1), [cell({ data: "0x00" })])).toMatch(/data/);
    expect(reserveSweepRefusal(sweep(1, { outputs: [{ lock: reserve, type: null }] }), [cell()])).toMatch(/itself/);
    expect(reserveSweepRefusal(sweep(2), [cell()])).toMatch(/gone/);
    expect(reserveSweepRefusal(sweep(1, { header_deps: ["0x" + "00".repeat(32)] }), [cell()])).toMatch(/headers/);
    expect(reserveSweepRefusal(sweep(1, { cell_deps: [{}, {}] }), [cell()])).toMatch(/scripts/);
    expect(reserveSweepRefusal(sweep(0), [])).toMatch(/1 to 64/);
  });
  test("a malformed input out point is refused", () => {
    expect(sweepOutPoints({ inputs: [{ previous_output: { tx_hash: "0x12", index: "0x0" } }] })).toBeNull();
  });
});

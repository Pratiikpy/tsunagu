import "fake-indexeddb/auto";
import { describe, expect, test } from "vitest";
import { openSignerStore } from "../src/idb-store.js";

let n = 0;
const fresh = () => openSignerStore(`test-${Date.now()}-${n++}`);

describe("IndexedDB signer store (T-3)", () => {
  test("get returns null for a missing key and the value after put", async () => {
    const s = await fresh();
    expect(await s.get("aa")).toBeNull();
    await s.put("aa", "0102");
    expect(await s.get("aa")).toBe("0102");
  });

  test("insertIfAbsent only writes once", async () => {
    const s = await fresh();
    expect(await s.insertIfAbsent("0b", "01")).toBe(true);
    expect(await s.insertIfAbsent("0b", "02")).toBe(false);
    expect(await s.get("0b")).toBe("01");
  });

  test("compareAndSwap replaces only when the current value matches (null = absent)", async () => {
    const s = await fresh();
    expect(await s.compareAndSwap("0b", "ff", "01")).toBe(false);
    expect(await s.compareAndSwap("0b", null, "01")).toBe(true);
    expect(await s.compareAndSwap("0b", null, "02")).toBe(false);
    expect(await s.compareAndSwap("0b", "01", "02")).toBe(true);
    expect(await s.get("0b")).toBe("02");
  });

  test("concurrent compareAndSwap calls: exactly one wins", async () => {
    const s = await fresh();
    await s.put("0b", "00");
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => s.compareAndSwap("0b", "00", (i + 1).toString(16).padStart(2, "0"))));
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  test("delete removes a key; dump lists every entry", async () => {
    const s = await fresh();
    await s.put("0a", "01");
    await s.put("0c", "02");
    await s.delete("0a");
    expect(await s.dump()).toEqual([["0c", "02"]]);
  });

  test("data survives reopening the same database", async () => {
    const name = `persist-${Date.now()}`;
    const s1 = await openSignerStore(name);
    await s1.put("0b", "0a");
    s1.close();
    const s2 = await openSignerStore(name);
    expect(await s2.get("0b")).toBe("0a");
  });

  test("rejects keys and values that are not lowercase hex", async () => {
    const s = await fresh();
    await expect(s.put("XY", "00")).rejects.toThrow();
    await expect(s.put("aa", "0g")).rejects.toThrow();
  });
});

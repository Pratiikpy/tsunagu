import { describe, expect, it, test } from "vitest";
import { avatarOf, imageIdOf, apiAccessConfigFromJson, apiAccessConfigToJson, defaultApiAccessConfig, validateApiAccessConfig, defaultMeteredConfig, meteredConfigFromJson, meteredConfigToJson, shouldBuyNext, validateMeteredConfig, splitAmounts, validateSplit, addMonth, defaultMembershipConfig, hasPerks, membershipConfigFromJson, membershipConfigToJson, membershipState, nextPeriodEnd, validateMembershipConfig, invoiceNumber, invoiceState, invoiceTotal, validateInvoiceDraft, defaultShopConfig, nextFulfilment, shopConfigFromJson, shopConfigToJson, shopTotal, validateShopConfig, defaultUnlockConfig, UNLOCK_MAX_BYTES, unlockConfigFromJson, unlockConfigToJson, unlockKindOf, validateUnlockConfig, askConfigFromJson, askConfigToJson, defaultAskConfig, validateAnswer, validateAskConfig, validateQuestion, defaultTipConfig, themeOf, tipAmountAllowed, tipConfigFromJson, tipConfigToJson, validateBlockTitle, validateGroupOrderDraft, validateTipConfig, type TipConfig } from "../src/blocks.js";

const CKB = 100_000_000n;
const cfg = (o: Partial<TipConfig>): TipConfig => ({ ...defaultTipConfig(), ...o });

describe("tip jar rules", () => {
  test("the default tip jar is valid", () => {
    expect(validateTipConfig(defaultTipConfig())).toEqual({ ok: true });
  });
  test("refuses empty, too many, too small, too large, repeated and unsorted amounts", () => {
    expect(validateTipConfig(cfg({ amounts: [], anyAmount: false })).ok).toBe(false);
    expect(validateTipConfig(cfg({ amounts: [1n, 2n, 3n, 4n, 5n].map((x) => x * CKB) })).ok).toBe(false);
    expect(validateTipConfig(cfg({ amounts: [CKB / 2n] })).ok).toBe(false);
    expect(validateTipConfig(cfg({ amounts: [100_001n * CKB] })).ok).toBe(false);
    expect(validateTipConfig(cfg({ amounts: [5n * CKB, 5n * CKB] })).ok).toBe(false);
    expect(validateTipConfig(cfg({ amounts: [5n * CKB, 2n * CKB] })).ok).toBe(false);
    expect(validateTipConfig(cfg({ thankYou: "x".repeat(281) })).ok).toBe(false);
  });
  test("any amount alone is enough", () => {
    expect(validateTipConfig(cfg({ amounts: [], anyAmount: true })).ok).toBe(true);
  });
  test("a fan may pay a listed amount, or any amount in range only when allowed", () => {
    const fixed = cfg({ amounts: [2n * CKB, 20n * CKB], anyAmount: false });
    expect(tipAmountAllowed(fixed, 20n * CKB)).toBe(true);
    expect(tipAmountAllowed(fixed, 7n * CKB)).toBe(false);
    const open = cfg({ amounts: [2n * CKB], anyAmount: true });
    expect(tipAmountAllowed(open, 7n * CKB)).toBe(true);
    expect(tipAmountAllowed(open, CKB / 2n)).toBe(false);
    expect(tipAmountAllowed(open, 100_001n * CKB)).toBe(false);
  });
  test("titles: present and short", () => {
    expect(validateBlockTitle("Send Hana a treat").ok).toBe(true);
    expect(validateBlockTitle("   ").ok).toBe(false);
    expect(validateBlockTitle("x".repeat(61)).ok).toBe(false);
  });
});

describe("stored config", () => {
  test("round-trips through JSON", () => {
    const c = cfg({ amounts: [3n * CKB, 30n * CKB], anyAmount: false, messages: false, thankYou: "ありがとう" });
    expect(tipConfigFromJson(JSON.parse(JSON.stringify(tipConfigToJson(c))))).toEqual(c);
  });
  test("malformed config is refused, never guessed", () => {
    expect(tipConfigFromJson(null)).toBeNull();
    expect(tipConfigFromJson({ amounts: [5], anyAmount: true, messages: true, thankYou: "" })).toBeNull();
    expect(tipConfigFromJson({ amounts: ["-5"], anyAmount: true, messages: true, thankYou: "" })).toBeNull();
    expect(tipConfigFromJson({ amounts: ["5"], anyAmount: "yes", messages: true, thankYou: "" })).toBeNull();
  });
});

describe("looks", () => {
  test("known looks pass through; the old default and anything unknown is Sticker", () => {
    expect(themeOf("mochi")).toBe("mochi");
    expect(themeOf("notebook")).toBe("notebook");
    expect(themeOf("washi")).toBe("sticker");
    expect(themeOf(null)).toBe("sticker");
  });
});

describe("group order drafts", () => {
  const now = 1_800_000_000_000;
  const d = { title: "Sticker sheets, batch 3", description: "Osaka shop run", unitPrice: 35n * CKB, target: 30, deadlineMs: now + 4 * 86_400_000 };
  test("a sensible order passes", () => {
    expect(validateGroupOrderDraft(d, now)).toEqual({ ok: true });
  });
  test("refuses a bad price, target or deadline, with the field named", () => {
    expect(validateGroupOrderDraft({ ...d, unitPrice: CKB / 2n }, now)).toMatchObject({ ok: false, field: "unitPrice" });
    expect(validateGroupOrderDraft({ ...d, target: 1 }, now)).toMatchObject({ ok: false, field: "target" });
    expect(validateGroupOrderDraft({ ...d, target: 2.5 }, now)).toMatchObject({ ok: false, field: "target" });
    expect(validateGroupOrderDraft({ ...d, deadlineMs: now + 30 * 60_000 }, now)).toMatchObject({ ok: false, field: "deadline" });
    expect(validateGroupOrderDraft({ ...d, deadlineMs: now + 14 * 86_400_000 }, now)).toMatchObject({ ok: false, field: "deadline" });
    expect(validateGroupOrderDraft({ ...d, description: "x".repeat(281) }, now)).toMatchObject({ ok: false, field: "description" });
    expect(validateGroupOrderDraft({ ...d, title: "" }, now)).toMatchObject({ ok: false, field: "title" });
  });
});

describe("reply or refund", () => {
  const key = `02${"ab".repeat(32)}`;
  test("the default is valid and round-trips through JSON", () => {
    const c = defaultAskConfig(key);
    expect(validateAskConfig(c)).toEqual({ ok: true });
    expect(askConfigFromJson(JSON.parse(JSON.stringify(askConfigToJson(c))))).toEqual(c);
  });
  test("refuses bad prices, answer windows, limits and a missing key", () => {
    expect(validateAskConfig({ ...defaultAskConfig(key), price: 0n }).ok).toBe(false);
    expect(validateAskConfig({ ...defaultAskConfig(key), daysToAnswer: 13 }).ok).toBe(false);
    expect(validateAskConfig({ ...defaultAskConfig(key), maxOpen: 0 }).ok).toBe(false);
    expect(validateAskConfig({ ...defaultAskConfig("nope") }).ok).toBe(false);
  });
  test("questions and answers must have words, within their limits", () => {
    expect(validateQuestion("  ").ok).toBe(false);
    expect(validateQuestion("Which paper?").ok).toBe(true);
    expect(validateQuestion("x".repeat(501)).ok).toBe(false);
    expect(validateAnswer("y".repeat(2001)).ok).toBe(false);
  });
});

describe("unlock", () => {
  test("a draft without a file is valid to save but not to publish", () => {
    const c = defaultUnlockConfig();
    expect(validateUnlockConfig(c, { requireFile: false })).toEqual({ ok: true });
    expect(validateUnlockConfig(c, { requireFile: true }).ok).toBe(false);
    expect(validateUnlockConfig({ ...c, assetId: "a" }, { requireFile: true })).toEqual({ ok: true });
  });
  test("refuses bad prices and files over 100 MB, and round-trips through JSON", () => {
    const c = { ...defaultUnlockConfig(), assetId: "a", kind: "video" as const, fileName: "vlog.mp4", bytes: 1234 };
    expect(validateUnlockConfig({ ...c, price: 0n }, { requireFile: true }).ok).toBe(false);
    expect(validateUnlockConfig({ ...c, bytes: UNLOCK_MAX_BYTES + 1 }, { requireFile: true }).ok).toBe(false);
    expect(unlockConfigFromJson(JSON.parse(JSON.stringify(unlockConfigToJson(c))))).toEqual(c);
    expect(unlockConfigFromJson({ ...unlockConfigToJson(c), kind: "exe" })).toBeNull();
  });
  test("classifies files by type", () => {
    expect(unlockKindOf("video/mp4")).toBe("video");
    expect(unlockKindOf("image/png")).toBe("image");
    expect(unlockKindOf("audio/mpeg")).toBe("audio");
    expect(unlockKindOf("application/pdf")).toBe("file");
  });
});

describe("shop item", () => {
  const courier = { id: "courier", kind: "courier" as const, label: "Courier in Japan", fee: 3n * 100_000_000n };
  test("the default is valid and round-trips through JSON", () => {
    const c = { ...defaultShopConfig(), delivery: [...defaultShopConfig().delivery, courier] };
    expect(validateShopConfig(c)).toEqual({ ok: true });
    expect(shopConfigFromJson(JSON.parse(JSON.stringify(shopConfigToJson(c))))).toEqual(c);
  });
  test("refuses bad prices, stock, limits and delivery options", () => {
    const c = defaultShopConfig();
    expect(validateShopConfig({ ...c, price: 0n }).ok).toBe(false);
    expect(validateShopConfig({ ...c, stock: -1 }).ok).toBe(false);
    expect(validateShopConfig({ ...c, stock: 1.5 }).ok).toBe(false);
    expect(validateShopConfig({ ...c, maxPerOrder: 21 }).ok).toBe(false);
    expect(validateShopConfig({ ...c, delivery: [] }).ok).toBe(false);
    expect(validateShopConfig({ ...c, delivery: [{ ...courier, kind: "meetup" }] }).ok).toBe(false);
    expect(validateShopConfig({ ...c, delivery: [courier, courier] }).ok).toBe(false);
    expect(validateShopConfig({ ...c, stock: null }).ok).toBe(true);
  });
  test("totals price times quantity plus the delivery fee, and refuses impossible orders", () => {
    const c = { ...defaultShopConfig(), delivery: [...defaultShopConfig().delivery, courier] };
    expect(shopTotal(c, 2, "meetup")).toBe(20n * 100_000_000n);
    expect(shopTotal(c, 2, "courier")).toBe(23n * 100_000_000n);
    expect(shopTotal(c, 0, "meetup")).toBeNull();
    expect(shopTotal(c, 6, "meetup")).toBeNull();
    expect(shopTotal(c, 1, "drone")).toBeNull();
  });
  test("only the creator sends and only the buyer confirms receipt", () => {
    expect(nextFulfilment("new", "send", "creator")).toBe("sent");
    expect(nextFulfilment("new", "send", "buyer")).toBeNull();
    expect(nextFulfilment("sent", "receive", "buyer")).toBe("received");
    expect(nextFulfilment("sent", "receive", "creator")).toBeNull();
    expect(nextFulfilment("received", "send", "creator")).toBeNull();
  });
  test("the buyer confirms only what the seller has sent: nothing can arrive before it leaves", () => {
    expect(nextFulfilment("new", "receive", "buyer")).toBeNull();
    expect(nextFulfilment("received", "receive", "buyer")).toBeNull();
  });
});

describe("invoices", () => {
  const ckbN = (n: number) => BigInt(n) * 100_000_000n;
  const base = { client: "Kumo Stationery", title: "Spring sticker designs", note: "", dueDays: 7, lines: [{ description: "Sticker design", quantity: 1, unitPrice: ckbN(400) }, { description: "Proof sheet", quantity: 2, unitPrice: ckbN(60) }] };
  test("totals its lines and accepts a valid draft", () => {
    expect(invoiceTotal(base.lines)).toBe(ckbN(520));
    expect(validateInvoiceDraft(base)).toEqual({ ok: true });
  });
  test("refuses empty clients, bad lines, oversized totals and odd due dates", () => {
    expect(validateInvoiceDraft({ ...base, client: " " }).ok).toBe(false);
    expect(validateInvoiceDraft({ ...base, lines: [] }).ok).toBe(false);
    expect(validateInvoiceDraft({ ...base, lines: [{ description: "x", quantity: 0, unitPrice: ckbN(1) }] }).ok).toBe(false);
    expect(validateInvoiceDraft({ ...base, lines: [{ description: "x", quantity: 2, unitPrice: ckbN(60_000) }] }).ok).toBe(false);
    expect(validateInvoiceDraft({ ...base, dueDays: 10 }).ok).toBe(false);
  });
  test("numbers read like bills, and state favours paid, then paying, then the due date", () => {
    expect(invoiceNumber(12)).toBe("TSG-B-0012");
    const at = { paid: false, voided: false, paymentInFlight: false, dueAt: 1000, now: 500 };
    expect(invoiceState(at)).toBe("open");
    expect(invoiceState({ ...at, now: 1500 })).toBe("overdue");
    expect(invoiceState({ ...at, paymentInFlight: true, now: 1500 })).toBe("paying");
    expect(invoiceState({ ...at, paid: true, now: 1500 })).toBe("paid");
    expect(invoiceState({ ...at, voided: true })).toBe("void");
  });
});

describe("membership", () => {
  const day = 86_400_000;
  test("config validates and round-trips", () => {
    const c = defaultMembershipConfig();
    expect(validateMembershipConfig(c)).toEqual({ ok: true });
    expect(membershipConfigFromJson(JSON.parse(JSON.stringify(membershipConfigToJson(c))))).toEqual(c);
    expect(validateMembershipConfig({ ...c, perks: [] }).ok).toBe(false);
    expect(validateMembershipConfig({ ...c, price: 0n }).ok).toBe(false);
  });
  test("a month is a calendar month, clamped at short months", () => {
    expect(new Date(addMonth(Date.UTC(2026, 0, 31))).toISOString().slice(0, 10)).toBe("2026-02-28");
    expect(new Date(addMonth(Date.UTC(2026, 11, 5))).toISOString().slice(0, 10)).toBe("2027-01-05");
  });
  test("moves from active to renew-due to grace to lapsed; perks hold until lapsed", () => {
    const end = Date.UTC(2026, 11, 31);
    const at = (now: number) => membershipState({ everPaid: true, cancelled: false, periodEnd: end, now });
    expect(at(end - 10 * day)).toBe("active");
    expect(at(end - 2 * day)).toBe("renew_due");
    expect(at(end + day)).toBe("grace");
    expect(at(end + 4 * day)).toBe("lapsed");
    expect(hasPerks(at(end + day))).toBe(true);
    expect(hasPerks(at(end + 4 * day))).toBe(false);
    expect(membershipState({ everPaid: false, cancelled: false, periodEnd: end, now: end - 10 * day })).toBe("joining");
  });
  test("a member who stops keeps perks to the end of the paid month", () => {
    const end = Date.UTC(2026, 11, 31);
    expect(membershipState({ everPaid: true, cancelled: true, periodEnd: end, now: end - day })).toBe("cancelled");
    expect(membershipState({ everPaid: true, cancelled: true, periodEnd: end, now: end + day })).toBe("lapsed");
  });
  test("renewing on time continues the month; renewing late starts a new one", () => {
    const end = Date.UTC(2026, 11, 31);
    expect(nextPeriodEnd(end, end - day)).toBe(addMonth(end));
    expect(nextPeriodEnd(end, end + 2 * day)).toBe(addMonth(end));
    expect(nextPeriodEnd(end, end + 5 * day)).toBe(addMonth(end + 5 * day));
    expect(nextPeriodEnd(null, end)).toBe(addMonth(end));
  });
});

describe("splits", () => {
  test("validates collaborators and their shares", () => {
    expect(validateSplit([{ userId: "yui", basisPoints: 3000 }], "hana")).toEqual({ ok: true });
    expect(validateSplit([], "hana").ok).toBe(false);
    expect(validateSplit([{ userId: "hana", basisPoints: 3000 }], "hana").ok).toBe(false);
    expect(validateSplit([{ userId: "yui", basisPoints: 3000 }, { userId: "yui", basisPoints: 1000 }], "hana").ok).toBe(false);
    expect(validateSplit([{ userId: "yui", basisPoints: 50 }], "hana").ok).toBe(false);
    expect(validateSplit([{ userId: "yui", basisPoints: 6000 }, { userId: "ren", basisPoints: 5000 }], "hana").ok).toBe(false);
  });
  test("pays floor shares and the owner keeps the remainder, adding up exactly", () => {
    const r = splitAmounts(49_500_000_000n, [{ userId: "yui", basisPoints: 3000 }]);
    expect(r.payouts).toEqual([{ userId: "yui", amount: 14_850_000_000n }]);
    expect(r.ownerKeeps).toBe(34_650_000_000n);
    const odd = splitAmounts(101n, [{ userId: "a", basisPoints: 3333 }, { userId: "b", basisPoints: 3333 }]);
    expect(odd.payouts.map((p) => p.amount)).toEqual([33n, 33n]);
    expect(odd.ownerKeeps + odd.payouts.reduce((t, p) => t + p.amount, 0n)).toBe(101n);
  });
});

describe("pay per chapter", () => {
  const ch = (i: number) => ({ assetId: `a${i}`, title: `Chapter ${i}`, durationMs: 120_000, bytes: 1000 });
  test("config validates and round-trips", () => {
    const c = { ...defaultMeteredConfig(), chapters: [ch(1), ch(2)] };
    expect(validateMeteredConfig(c, { requireChapters: true })).toEqual({ ok: true });
    expect(validateMeteredConfig({ ...c, chapters: [ch(1)] }, { requireChapters: true }).ok).toBe(false);
    expect(validateMeteredConfig({ ...c, pricePerChapter: 0n }, { requireChapters: false }).ok).toBe(false);
    expect(meteredConfigFromJson(JSON.parse(JSON.stringify(meteredConfigToJson(c))))).toEqual(c);
  });
  test("buys the next chapter only when it's near, unpaid, and within the cap", () => {
    const base = { nextIndex: 2, chapters: 8, nextIsPaid: false, secondsLeftInCurrent: 5, spent: 2n, price: 2n, cap: 10n };
    expect(shouldBuyNext(base)).toBe(true);
    expect(shouldBuyNext({ ...base, secondsLeftInCurrent: 30 })).toBe(false);
    expect(shouldBuyNext({ ...base, nextIsPaid: true })).toBe(false);
    expect(shouldBuyNext({ ...base, nextIndex: 8 })).toBe(false);
    expect(shouldBuyNext({ ...base, spent: 9n })).toBe(false);
    expect(shouldBuyNext({ ...base, spent: 8n })).toBe(true);
  });
});

describe("access for apps", () => {
  test("validates price and scopes and round-trips", () => {
    const c = defaultApiAccessConfig();
    expect(validateApiAccessConfig(c)).toEqual({ ok: true });
    expect(validateApiAccessConfig({ ...c, pricePerRequest: 1n }).ok).toBe(false);
    expect(validateApiAccessConfig({ ...c, scopes: [] }).ok).toBe(false);
    expect(validateApiAccessConfig({ ...c, scopes: ["catalogue", "catalogue"] }).ok).toBe(false);
    expect(validateApiAccessConfig({ ...c, scopes: ["secrets" as never] }).ok).toBe(false);
    expect(apiAccessConfigFromJson(JSON.parse(JSON.stringify(apiAccessConfigToJson(c))))).toEqual(c);
  });
});

describe("page pictures", () => {
  const id = "0b7c5d8e-1f2a-4b3c-9d4e-5f6a7b8c9d0e";
  it("keeps a shop photo through JSON and drops nothing else", () => {
    const c = { ...defaultShopConfig(), photo: id };
    expect(shopConfigFromJson(shopConfigToJson(c))).toEqual(c);
  });
  it("reads shop items saved before photos existed as having none", () => {
    const old = shopConfigToJson(defaultShopConfig());
    delete old.photo;
    expect(shopConfigFromJson(old)?.photo).toBeNull();
  });
  it("refuses a shop photo that is not an image id", () => {
    expect(shopConfigFromJson({ ...shopConfigToJson(defaultShopConfig()), photo: "../etc/passwd" })).toBeNull();
  });
  it("keeps an unlock cover and treats a malformed one as none", () => {
    const c = { ...defaultUnlockConfig(), cover: id };
    expect(unlockConfigFromJson(unlockConfigToJson(c))?.cover).toBe(id);
    expect(unlockConfigFromJson({ ...unlockConfigToJson(c), cover: "nope" })?.cover).toBeNull();
    expect(imageIdOf(id.toUpperCase())).toBeNull();
  });
});

describe("avatars", () => {
  it("falls back to the bunny for anything unknown", () => {
    expect(avatarOf("cat")).toBe("cat");
    expect(avatarOf("dragon")).toBe("bunny");
    expect(avatarOf(null)).toBe("bunny");
  });
});

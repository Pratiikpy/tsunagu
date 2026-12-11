/**
 * Page blocks and looks (LLD §3.2). Only the tip jar exists so far; the other block types arrive
 * with their features. Every rule here is enforced again by the server before money moves.
 */
import { SHANNONS_PER_CKB } from "./money.js";
import { MAX_HOLD_DAYS, MAX_HOLD_DEADLINE_MS, MAX_OPEN_HOLDS_PER_CREATOR, type Check } from "./rules.js";

export const THEMES = ["sticker", "mochi", "notebook"] as const;
export type Theme = (typeof THEMES)[number];

/** Older accounts stored "washi" before the looks were named; it is the Sticker look. */
/** The characters a creator can pick as their picture (Settings → Profile). */
export const AVATARS = ["bunny", "mochi", "cat", "sprout", "drop"] as const;
export type Avatar = (typeof AVATARS)[number];

/** A stored avatar choice, or the bunny when it is missing or unknown. */
export function avatarOf(stored: string | null | undefined): Avatar {
  return (AVATARS as readonly string[]).includes(stored ?? "") ? (stored as Avatar) : "bunny";
}

export function themeOf(stored: string | null | undefined): Theme {
  return (THEMES as readonly string[]).includes(stored ?? "") ? (stored as Theme) : "sticker";
}

export const TIP_MIN = 1n * SHANNONS_PER_CKB;
export const TIP_MAX = 100_000n * SHANNONS_PER_CKB;
export const TIP_MAX_AMOUNTS = 4;
export const BLOCK_TITLE_MAX = 60;
export const THANK_YOU_MAX = 280;

export interface TipConfig {
  /** Suggested amounts in shannons, ascending, 1 to 4 of them. */
  readonly amounts: readonly bigint[];
  /** Fans may type their own amount (between TIP_MIN and TIP_MAX). */
  readonly anyAmount: boolean;
  /** Fans may add a note, shown on the thank-you wall. */
  readonly messages: boolean;
  /** Shown to the fan after paying. */
  readonly thankYou: string;
}

export function defaultTipConfig(): TipConfig {
  return { amounts: [1n, 5n, 10n, 50n].map((c) => c * SHANNONS_PER_CKB), anyAmount: true, messages: true, thankYou: "Thank you so much!" };
}

const fail = (field: string, reason: string): Check => ({ ok: false, field, reason });

export function validateBlockTitle(title: string): Check {
  if (!title.trim()) return fail("title", "Give it a title");
  if (title.length > BLOCK_TITLE_MAX) return fail("title", `Keep the title under ${BLOCK_TITLE_MAX + 1} characters`);
  return { ok: true };
}

/** Blocks whose first title names their creator. */
export type NamedBlockType = "tip" | "ask" | "membership";

/** The title a new block starts with, naming the creator as her page does (at most 60 characters). */
export function defaultBlockTitle(type: NamedBlockType, name: string): string {
  const title = type === "ask" ? `Ask ${name} anything` : type === "membership" ? `${name}'s club` : `Send ${name} a treat`;
  return title.slice(0, BLOCK_TITLE_MAX);
}

/**
 * When a creator changes the name on her page, a block still carrying the title it started with
 * (made from an earlier name, or from her handle before she set one) follows the new name. A title
 * she wrote herself is hers and never changes. Null when this title stays as it is.
 */
export function renamedBlockTitle(title: string, type: string, earlierNames: readonly string[], newName: string): string | null {
  if (type !== "tip" && type !== "ask" && type !== "membership") return null;
  // A request block's title follows its kind (a question, a commission, a booking): any of them
  // made from an earlier name follows the new one (QA area B: "Commission <handle>" stayed).
  const forms = type === "ask" ? REQUEST_KINDS.map((k) => (n: string) => requestTitle(k, n)) : [(n: string) => defaultBlockTitle(type, n)];
  for (const form of forms) {
    if (earlierNames.some((n) => n && n !== newName && form(n) === title)) return form(newName);
  }
  return null;
}

/** The title a request block starts with for its kind, naming the creator (at most 60 characters). */
export function requestTitle(kind: RequestKind, name: string): string {
  const title = kind === "booking" ? `Book a session with ${name}` : kind === "commission" ? `Commission ${name}` : `Ask ${name} anything`;
  return title.slice(0, BLOCK_TITLE_MAX);
}

export function validateTipConfig(c: TipConfig, symbol = "CKB"): Check {
  if (c.amounts.length === 0 && !c.anyAmount) return fail("amounts", "Offer at least one amount, or let fans type their own");
  if (c.amounts.length > TIP_MAX_AMOUNTS) return fail("amounts", `Offer at most ${TIP_MAX_AMOUNTS} amounts`);
  for (const a of c.amounts) {
    if (a < TIP_MIN) return fail("amounts", `Each amount must be at least 1 ${symbol}`);
    if (a > TIP_MAX) return fail("amounts", `Each amount must be at most 100,000 ${symbol}`);
  }
  if (new Set(c.amounts.map(String)).size !== c.amounts.length) return fail("amounts", "Each amount can appear once");
  for (let i = 1; i < c.amounts.length; i++) {
    if ((c.amounts[i] as bigint) < (c.amounts[i - 1] as bigint)) return fail("amounts", "List the amounts from smallest to largest");
  }
  if (c.thankYou.length > THANK_YOU_MAX) return fail("thankYou", `Keep the thank-you note under ${THANK_YOU_MAX + 1} characters`);
  return { ok: true };
}

/** May a fan pay `amount` to this tip jar? */
export function tipAmountAllowed(c: TipConfig, amount: bigint): boolean {
  if (c.amounts.includes(amount)) return true;
  return c.anyAmount && amount >= TIP_MIN && amount <= TIP_MAX;
}

/** The JSON stored in `blocks.config` (amounts as decimal strings, since JSON has no bigint). */
export function tipConfigToJson(c: TipConfig): Record<string, unknown> {
  return { amounts: c.amounts.map(String), anyAmount: c.anyAmount, messages: c.messages, thankYou: c.thankYou };
}

/** Read stored or submitted config. Anything malformed is null, never a guess. */
export function tipConfigFromJson(raw: unknown): TipConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.amounts) || typeof r.anyAmount !== "boolean" || typeof r.messages !== "boolean" || typeof r.thankYou !== "string") return null;
  const amounts: bigint[] = [];
  for (const a of r.amounts) {
    if (typeof a !== "string" || !/^[0-9]{1,30}$/.test(a)) return null;
    amounts.push(BigInt(a));
  }
  return { amounts, anyAmount: r.anyAmount, messages: r.messages, thankYou: r.thankYou };
}

/** A group order as the creator sets it up (design board V3NewOrder). */
export interface GroupOrderDraft {
  readonly title: string;
  readonly description: string;
  /** What each person pays, in shannons. */
  readonly unitPrice: bigint;
  /** How many people must join for the order to happen. */
  readonly target: number;
  /** When joining closes; unfilled orders return everyone's money then. */
  readonly deadlineMs: number;
}

export const GROUP_ORDER_DESCRIPTION_MAX = 280;
const HOUR_MS = 3_600_000;

/** Checks that need no hub data. Receiving room and open holds are checked by validateGroupOrder. */
/** `symbol` names the asset the order is priced in (CKB or RUSD; both have 8 decimals). */
export function validateGroupOrderDraft(d: GroupOrderDraft, nowMs: number, symbol = "CKB"): Check {
  const title = validateBlockTitle(d.title);
  if (!title.ok) return title;
  if (d.description.length > GROUP_ORDER_DESCRIPTION_MAX) return fail("description", `Keep the description under ${GROUP_ORDER_DESCRIPTION_MAX + 1} characters`);
  if (d.unitPrice < TIP_MIN) return fail("unitPrice", `Each person pays at least 1 ${symbol}`);
  if (d.unitPrice > TIP_MAX) return fail("unitPrice", `Each person pays at most 100,000 ${symbol}`);
  if (!Number.isInteger(d.target) || d.target < 2 || d.target > MAX_OPEN_HOLDS_PER_CREATOR) return fail("target", `Between 2 and ${MAX_OPEN_HOLDS_PER_CREATOR} people`);
  const ahead = d.deadlineMs - nowMs;
  if (ahead < HOUR_MS) return fail("deadline", "The deadline must be at least an hour away");
  if (ahead > MAX_HOLD_DEADLINE_MS) return fail("deadline", `The deadline can be at most ${MAX_HOLD_DAYS} days away`);
  return { ok: true };
}

/** A funding goal as the creator sets it up (design board C_EditGoal). */
export interface GoalDraft {
  readonly title: string;
  readonly description: string;
  /** The amount to reach, in shannons. */
  readonly target: bigint;
  /** The smallest share a supporter can hold. */
  readonly minShare: bigint;
  readonly deadlineMs: number;
}

/** The largest goal (1,000,000 in base units of 10^8): its oracle statement carries it as a JSON number. */
export const GOAL_TARGET_MAX = 1_000_000n * SHANNONS_PER_CKB;

export function validateGoalDraft(d: GoalDraft, nowMs: number, symbol = "CKB"): Check {
  const title = validateBlockTitle(d.title);
  if (!title.ok) return title;
  if (d.description.length > GROUP_ORDER_DESCRIPTION_MAX) return fail("description", `Keep the description under ${GROUP_ORDER_DESCRIPTION_MAX + 1} characters`);
  if (d.target < 10n * SHANNONS_PER_CKB) return fail("target", `Aim for at least 10 ${symbol}`);
  if (d.target > GOAL_TARGET_MAX) return fail("target", `Aim for at most 1,000,000 ${symbol}`);
  if (d.minShare < TIP_MIN || d.minShare > d.target) return fail("minShare", `The smallest share is at least 1 ${symbol} and at most the target`);
  const ahead = d.deadlineMs - nowMs;
  if (ahead < HOUR_MS) return fail("deadline", "The deadline must be at least an hour away");
  if (ahead > MAX_HOLD_DEADLINE_MS) return fail("deadline", `The deadline can be at most ${MAX_HOLD_DAYS} days away`);
  return { ok: true };
}

/**
 * What a paid request is (PRD §3.0, signature row): a written answer, a commissioned piece delivered
 * as a file and a message, or a booked session. Each is paid only on delivery, from a one-person hold.
 */
export type RequestKind = "question" | "commission" | "booking";
export const REQUEST_KINDS: readonly RequestKind[] = ["question", "commission", "booking"];

/** A paid question (design board C_EditAsk): answered within the time limit, or the money returns. */
export interface AskConfig {
  readonly kind: RequestKind;
  /** Booking: how long a session is, in minutes. */
  readonly sessionMinutes: number;
  /** Booking: the session start times on offer (ISO, UTC), each held by one person at most. */
  readonly slots: readonly string[];
  /** What a question costs, in shannons. */
  readonly price: bigint;
  /** Whole days the creator has to answer (1 to 12, the hold budget). */
  readonly daysToAnswer: number;
  /** Questions open at once; new askers wait for a free spot. */
  readonly maxOpen: number;
  /** The creator's pledge public key; askers seal their secrets to it (ADR-5). */
  readonly creatorPledgeKey: string;
}

export const QUESTION_MAX = 500;
/** A commission brief can be longer than a question. */
export const BRIEF_MAX = 1000;
export const BOOKING_SLOTS_MAX = 50;
/** After a session ends, the creator has this long to mark it done before the money goes back. */
export const BOOKING_GRACE_MS = 24 * 3_600_000;
const DAY_MS_ = 86_400_000;
export const ANSWER_MAX = 2000;

export function defaultAskConfig(creatorPledgeKey: string): AskConfig {
  return { kind: "question", sessionMinutes: 30, slots: [], price: 10n * SHANNONS_PER_CKB, daysToAnswer: 7, maxOpen: 5, creatorPledgeKey };
}

/**
 * When one request's money goes back if it isn't delivered: days to answer or deliver from now, or
 * for a booking the session's end plus a day's grace to mark it done.
 */
export function requestDeadline(c: AskConfig, nowMs: number, slotAtMs?: number): number {
  if (c.kind === "booking") return (slotAtMs ?? nowMs) + c.sessionMinutes * 60_000 + BOOKING_GRACE_MS;
  return nowMs + c.daysToAnswer * DAY_MS_;
}

/** Booking slots still open to book: in the future and early enough that the hold fits its limit. */
export function bookableSlots(c: AskConfig, nowMs: number): string[] {
  return c.slots.filter((s) => {
    const t = Date.parse(s);
    return t > nowMs && requestDeadline(c, nowMs, t) - nowMs <= MAX_HOLD_DEADLINE_MS;
  });
}

/**
 * Why a booking time can't be offered, or null when it can. The editor asks this as each time is
 * added, so a time is refused there and then rather than at Save (QA area B).
 */
export function bookingSlotProblem(c: AskConfig, nowMs: number, slot: string): string | null {
  const t = Date.parse(slot);
  if (Number.isNaN(t)) return "One of the times isn't a date";
  if (t <= nowMs) return "Every time must be in the future";
  if (requestDeadline(c, nowMs, t) - nowMs > MAX_HOLD_DEADLINE_MS) return "Offer times within the next 11 days, so the money can wait safely";
  return null;
}

export function validateAskConfig(c: AskConfig, nowMs = Date.now(), symbol = "CKB"): Check {
  if (!REQUEST_KINDS.includes(c.kind)) return fail("kind", "Choose a question, a commission or a booking");
  if (c.price < TIP_MIN || c.price > TIP_MAX) return fail("price", `A request costs between 1 and 100,000 ${symbol}`);
  if (c.kind === "booking") {
    if (!Number.isInteger(c.sessionMinutes) || c.sessionMinutes < 5 || c.sessionMinutes > 480) return fail("sessionMinutes", "A session lasts 5 minutes to 8 hours");
    if (c.slots.length === 0) return fail("slots", "Offer at least one time");
    if (c.slots.length > BOOKING_SLOTS_MAX) return fail("slots", `Offer at most ${BOOKING_SLOTS_MAX} times`);
    if (new Set(c.slots).size !== c.slots.length) return fail("slots", "Each time can be offered once");
    for (const s of c.slots) {
      const problem = bookingSlotProblem(c, nowMs, s);
      if (problem) return fail("slots", problem);
    }
  }
  if (!Number.isInteger(c.daysToAnswer) || c.daysToAnswer < 1 || c.daysToAnswer > MAX_HOLD_DAYS) return fail("daysToAnswer", `Answer within 1 to ${MAX_HOLD_DAYS} days`);
  if (!Number.isInteger(c.maxOpen) || c.maxOpen < 1 || c.maxOpen > 20) return fail("maxOpen", "Between 1 and 20 questions open at once");
  if (!/^0[23][0-9a-f]{64}$/.test(c.creatorPledgeKey)) return fail("creatorPledgeKey", "Open your pocket on this device to set this up");
  return { ok: true };
}

export function validateQuestion(q: string): Check {
  const n = [...q.trim()].length;
  if (n === 0) return fail("question", "Write your question");
  return n <= QUESTION_MAX ? { ok: true } : fail("question", `At most ${QUESTION_MAX} characters`);
}

export function validateAnswer(a: string): Check {
  const n = [...a.trim()].length;
  if (n === 0) return fail("answer", "Write your answer");
  return n <= ANSWER_MAX ? { ok: true } : fail("answer", `At most ${ANSWER_MAX} characters`);
}

export function askConfigToJson(c: AskConfig): Record<string, unknown> {
  return { kind: c.kind, sessionMinutes: c.sessionMinutes, slots: [...c.slots], price: c.price.toString(), daysToAnswer: c.daysToAnswer, maxOpen: c.maxOpen, creatorPledgeKey: c.creatorPledgeKey };
}

export function validateBrief(kind: RequestKind, text: string): Check {
  const n = [...text.trim()].length;
  const max = kind === "commission" ? BRIEF_MAX : QUESTION_MAX;
  if (n === 0 && kind !== "booking") return fail("question", kind === "commission" ? "Describe what you'd like" : "Write your question");
  return n <= max ? { ok: true } : fail("question", `At most ${max} characters`);
}

export function askConfigFromJson(raw: unknown): AskConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.price !== "string" || !/^[0-9]{1,30}$/.test(r.price) || typeof r.daysToAnswer !== "number" || typeof r.maxOpen !== "number" || typeof r.creatorPledgeKey !== "string") return null;
  const kind = (REQUEST_KINDS as readonly unknown[]).includes(r.kind) ? (r.kind as RequestKind) : "question";
  const slots = Array.isArray(r.slots) ? r.slots.filter((x): x is string => typeof x === "string") : [];
  const sessionMinutes = typeof r.sessionMinutes === "number" ? r.sessionMinutes : 30;
  return { kind, sessionMinutes, slots, price: BigInt(r.price), daysToAnswer: r.daysToAnswer, maxOpen: r.maxOpen, creatorPledgeKey: r.creatorPledgeKey };
}

/** An unlock (design board C_EditUnlock): one encrypted file that opens the moment it is paid. */
export interface UnlockConfig {
  readonly price: bigint;
  /** The uploaded encrypted file, or null while the creator has not chosen one yet. */
  readonly assetId: string | null;
  /** What the file is, so the fan's page can play or show it: video, audio, image or file. */
  readonly kind: UnlockKind;
  readonly fileName: string;
  readonly bytes: number;
  /** A line about what the fan gets, shown before buying. */
  readonly description: string;
  /** A preview picture shown blurred on the page (an uploaded image's id, blurred before upload), or null. */
  readonly cover: string | null;
}

export type UnlockKind = "video" | "audio" | "image" | "file";
/** Largest file an unlock takes; the whole file is decrypted in the fan's browser. */
export const UNLOCK_MAX_BYTES = 100 * 1024 * 1024;

export function unlockKindOf(mime: string): UnlockKind {
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("image/")) return "image";
  return "file";
}

export function defaultUnlockConfig(): UnlockConfig {
  return { price: 5n * SHANNONS_PER_CKB, assetId: null, kind: "file", fileName: "", bytes: 0, description: "", cover: null };
}

export function validateUnlockConfig(c: UnlockConfig, { requireFile }: { requireFile: boolean }, symbol = "CKB"): Check {
  if (c.price < TIP_MIN || c.price > TIP_MAX) return fail("price", `The price is between 1 and 100,000 ${symbol}`);
  if (c.description.length > GROUP_ORDER_DESCRIPTION_MAX) return fail("description", `Keep the description under ${GROUP_ORDER_DESCRIPTION_MAX + 1} characters`);
  if (requireFile && !c.assetId) return fail("assetId", "Choose the file fans unlock");
  if (c.bytes < 0 || c.bytes > UNLOCK_MAX_BYTES) return fail("bytes", "Files can be up to 100 MB");
  return { ok: true };
}

export function unlockConfigToJson(c: UnlockConfig): Record<string, unknown> {
  return { price: c.price.toString(), assetId: c.assetId, kind: c.kind, fileName: c.fileName, bytes: c.bytes, description: c.description, cover: c.cover };
}

export function unlockConfigFromJson(raw: unknown): UnlockConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const kinds: UnlockKind[] = ["video", "audio", "image", "file"];
  if (typeof r.price !== "string" || !/^[0-9]{1,30}$/.test(r.price) || !(r.assetId === null || typeof r.assetId === "string")
    || !kinds.includes(r.kind as UnlockKind) || typeof r.fileName !== "string" || typeof r.bytes !== "number" || typeof r.description !== "string") return null;
  return { price: BigInt(r.price), assetId: r.assetId as string | null, kind: r.kind as UnlockKind, fileName: r.fileName, bytes: r.bytes, description: r.description, cover: imageIdOf(r.cover) };
}

/** How a shop item reaches the buyer (design board C_EditShop). */
export interface DeliveryOption {
  readonly id: string;
  readonly kind: "meetup" | "courier";
  /** Where or how, as the buyer sees it: "Meet-up in Quezon City", "Courier anywhere in Japan". */
  readonly label: string;
  /** What the buyer pays on top for this option, in shannons (0 for a meet-up). */
  readonly fee: bigint;
}

/** A shop item: a thing with a price, a stock count and ways to get it. */
export interface ShopConfig {
  readonly price: bigint;
  /** Units left to sell; null means no limit. */
  readonly stock: number | null;
  readonly description: string;
  readonly delivery: readonly DeliveryOption[];
  /** The most one order may buy. */
  readonly maxPerOrder: number;
  /** A photo of the item (an uploaded image's id), or null. */
  readonly photo: string | null;
  /**
   * Choices the buyer picks one of (a size, a colour), each with its own price and stock (ADR-220).
   * Empty for an item with no choices; then `price` and `stock` apply. With choices, each choice's
   * own price and stock apply and the item's `stock` is not used.
   */
  readonly variants: readonly ShopVariant[];
}

/** One choice of a shop item: "M", "Sakura pink". */
export interface ShopVariant {
  readonly id: string;
  readonly label: string;
  /** What one unit of this choice costs, in the block's asset. */
  readonly price: bigint;
  /** Units of this choice left to sell; null means no limit. */
  readonly stock: number | null;
}

export const SHOP_MAX_VARIANTS = 12;
export const SHOP_VARIANT_LABEL_MAX = 40;

const IMAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** An uploaded image's id as stored in a block, or null for none or anything malformed. */
export function imageIdOf(v: unknown): string | null {
  return typeof v === "string" && IMAGE_ID.test(v) ? v : null;
}

export const SHOP_MAX_PER_ORDER = 20;
export const DELIVERY_NOTE_MAX = 300;

export function defaultShopConfig(): ShopConfig {
  return { price: 10n * SHANNONS_PER_CKB, stock: 10, description: "", delivery: [{ id: "meetup", kind: "meetup", label: "Meet-up", fee: 0n }], maxPerOrder: 5, photo: null, variants: [] };
}

export function validateShopConfig(c: ShopConfig, symbol = "CKB"): Check {
  if (c.price < TIP_MIN || c.price > TIP_MAX) return fail("price", `The price is between 1 and 100,000 ${symbol}`);
  if (c.stock !== null && (!Number.isInteger(c.stock) || c.stock < 0 || c.stock > 100_000)) return fail("stock", "Stock is a whole number up to 100,000");
  if (c.description.length > GROUP_ORDER_DESCRIPTION_MAX) return fail("description", `Keep the description under ${GROUP_ORDER_DESCRIPTION_MAX + 1} characters`);
  if (!Number.isInteger(c.maxPerOrder) || c.maxPerOrder < 1 || c.maxPerOrder > SHOP_MAX_PER_ORDER) return fail("maxPerOrder", `Between 1 and ${SHOP_MAX_PER_ORDER} per order`);
  if (c.delivery.length === 0 || c.delivery.length > 4) return fail("delivery", "Offer between one and four ways to get it");
  for (const d of c.delivery) {
    if (!/^[a-z0-9-]{1,20}$/.test(d.id) || (d.kind !== "meetup" && d.kind !== "courier")) return fail("delivery", "That delivery option can't be read");
    if (d.label.trim().length === 0 || d.label.length > 60) return fail("delivery", "Name each delivery option in up to 60 characters");
    if (d.fee < 0n || d.fee > TIP_MAX || (d.kind === "meetup" && d.fee !== 0n)) return fail("delivery", `A meet-up is free; a courier fee is up to 100,000 ${symbol}`);
  }
  if (new Set(c.delivery.map((d) => d.id)).size !== c.delivery.length) return fail("delivery", "Each delivery option needs its own id");
  if (c.variants.length > SHOP_MAX_VARIANTS) return fail("variants", `Offer at most ${SHOP_MAX_VARIANTS} choices`);
  if (c.variants.length === 1) return fail("variants", "Add at least two choices, or none");
  if (c.variants.length > 0 && c.stock !== null) return fail("stock", "With choices, set the stock for each choice");
  for (const v of c.variants) {
    if (!/^[a-z0-9-]{1,20}$/.test(v.id)) return fail("variants", "That choice can't be read");
    if (v.label.trim().length === 0 || v.label.length > SHOP_VARIANT_LABEL_MAX) return fail("variants", `Name each choice in up to ${SHOP_VARIANT_LABEL_MAX} characters`);
    if (v.price < TIP_MIN || v.price > TIP_MAX) return fail("variants", `Each choice costs between 1 and 100,000 ${symbol}`);
    if (v.stock !== null && (!Number.isInteger(v.stock) || v.stock < 0 || v.stock > 100_000)) return fail("variants", "Each choice's stock is a whole number up to 100,000");
  }
  if (new Set(c.variants.map((v) => v.id)).size !== c.variants.length) return fail("variants", "Each choice needs its own id");
  if (new Set(c.variants.map((v) => v.label.trim().toLowerCase())).size !== c.variants.length) return fail("variants", "Give each choice a different name");
  return { ok: true };
}

/** The choice a buyer picked, or null when the item has choices and none (or an unknown one) was picked. */
export function shopVariant(c: ShopConfig, variantId: string | null | undefined): ShopVariant | null {
  return c.variants.find((v) => v.id === variantId) ?? null;
}

/** What one order is made of before any discount: units times the unit price, and the delivery fee. */
export interface ShopLine { readonly unitPrice: bigint; readonly items: bigint; readonly deliveryFee: bigint; readonly variant: ShopVariant | null }

/** The order's parts, or null if the quantity, delivery or choice isn't one this item offers. */
export function shopLine(c: ShopConfig, quantity: number, deliveryId: string, variantId?: string | null): ShopLine | null {
  const d = c.delivery.find((x) => x.id === deliveryId);
  if (!d || !Number.isInteger(quantity) || quantity < 1 || quantity > c.maxPerOrder) return null;
  const variant = c.variants.length > 0 ? shopVariant(c, variantId) : null;
  if (c.variants.length > 0 && !variant) return null;
  if (c.variants.length === 0 && variantId) return null;
  const unitPrice = variant ? variant.price : c.price;
  return { unitPrice, items: unitPrice * BigInt(quantity), deliveryFee: d.fee, variant };
}

/** What one order costs before any discount: items times price, plus the chosen delivery's fee. */
export function shopTotal(c: ShopConfig, quantity: number, deliveryId: string, variantId?: string | null): bigint | null {
  const line = shopLine(c, quantity, deliveryId, variantId);
  return line ? line.items + line.deliveryFee : null;
}

/** The lowest price a buyer can pay per unit: the item's, or its cheapest choice's. */
export function shopFromPrice(c: ShopConfig): bigint {
  return c.variants.reduce<bigint | null>((m, v) => (m === null || v.price < m ? v.price : m), null) ?? c.price;
}

/** Whether the item's choices cost different amounts (then the page says "from"). */
export function shopPricesVary(c: ShopConfig): boolean {
  const first = c.variants[0];
  return first !== undefined && c.variants.some((v) => v.price !== first.price);
}

export function shopConfigToJson(c: ShopConfig): Record<string, unknown> {
  return { price: c.price.toString(), stock: c.stock, description: c.description, maxPerOrder: c.maxPerOrder, photo: c.photo, delivery: c.delivery.map((d) => ({ id: d.id, kind: d.kind, label: d.label, fee: d.fee.toString() })),
    variants: c.variants.map((v) => ({ id: v.id, label: v.label, price: v.price.toString(), stock: v.stock })) };
}

export function shopConfigFromJson(raw: unknown): ShopConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const amount = (v: unknown) => (typeof v === "string" && /^[0-9]{1,30}$/.test(v) ? BigInt(v) : null);
  const price = amount(r.price);
  if (price === null || !(r.stock === null || typeof r.stock === "number") || typeof r.description !== "string" || typeof r.maxPerOrder !== "number" || !Array.isArray(r.delivery)) return null;
  const delivery: DeliveryOption[] = [];
  for (const d of r.delivery as Array<Record<string, unknown>>) {
    const fee = amount(d?.fee);
    if (fee === null || typeof d.id !== "string" || (d.kind !== "meetup" && d.kind !== "courier") || typeof d.label !== "string") return null;
    delivery.push({ id: d.id, kind: d.kind, label: d.label, fee });
  }
  if (r.photo !== undefined && r.photo !== null && imageIdOf(r.photo) === null) return null;
  // Items saved before choices existed have none.
  const variants: ShopVariant[] = [];
  if (r.variants !== undefined) {
    if (!Array.isArray(r.variants)) return null;
    for (const v of r.variants as Array<Record<string, unknown>>) {
      const vPrice = amount(v?.price);
      if (vPrice === null || typeof v.id !== "string" || typeof v.label !== "string" || !(v.stock === null || typeof v.stock === "number")) return null;
      variants.push({ id: v.id, label: v.label, price: vPrice, stock: v.stock as number | null });
    }
  }
  return { price, stock: r.stock as number | null, description: r.description, maxPerOrder: r.maxPerOrder, delivery, photo: imageIdOf(r.photo), variants };
}

/** A shop order's journey after payment (F_ShopPaid): the creator marks it sent, the buyer confirms. */
export type FulfilmentStatus = "new" | "sent" | "received";

/**
 * The next step, or null if this person can't take it now. The buyer confirms only an order the
 * seller has marked sent (or handed over): confirming one still waiting to leave would tell the
 * seller it arrived before she sent it, and file it as done on her side.
 */
export function nextFulfilment(current: FulfilmentStatus, action: "send" | "receive", actor: "creator" | "buyer"): FulfilmentStatus | null {
  if (action === "send" && actor === "creator" && current === "new") return "sent";
  if (action === "receive" && actor === "buyer" && current === "sent") return "received";
  return null;
}

/** An invoice for a client (design board C_NewInvoice). */
export interface InvoiceLine { readonly description: string; readonly quantity: number; readonly unitPrice: bigint }
export interface InvoiceDraft {
  readonly client: string;
  readonly title: string;
  readonly lines: readonly InvoiceLine[];
  readonly note: string;
  readonly dueDays: number;
}

export const INVOICE_DUE_DAYS = [7, 14, 30] as const;
export const INVOICE_MAX_LINES = 20;

export function invoiceTotal(lines: readonly InvoiceLine[]): bigint {
  return lines.reduce((sum, l) => sum + l.unitPrice * BigInt(l.quantity), 0n);
}

export function validateInvoiceDraft(d: InvoiceDraft, symbol = "CKB"): Check {
  if (d.client.trim().length === 0 || d.client.length > 80) return fail("client", "Who is it for? Up to 80 characters");
  if (d.title.trim().length === 0 || d.title.length > 80) return fail("title", "What is it for? Up to 80 characters");
  if (d.lines.length === 0 || d.lines.length > INVOICE_MAX_LINES) return fail("lines", `Add between 1 and ${INVOICE_MAX_LINES} items`);
  for (const l of d.lines) {
    if (l.description.trim().length === 0 || l.description.length > 120) return fail("lines", "Describe each item in up to 120 characters");
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > 1000) return fail("lines", "Quantities are whole numbers from 1 to 1,000");
    if (l.unitPrice < TIP_MIN || l.unitPrice > TIP_MAX) return fail("lines", `Each item costs between 1 and 100,000 ${symbol}`);
  }
  if (invoiceTotal(d.lines) > TIP_MAX) return fail("lines", `An invoice totals at most 100,000 ${symbol}`);
  if (d.note.length > GROUP_ORDER_DESCRIPTION_MAX) return fail("note", `Keep the note under ${GROUP_ORDER_DESCRIPTION_MAX + 1} characters`);
  if (!(INVOICE_DUE_DAYS as readonly number[]).includes(d.dueDays)) return fail("dueDays", "Due in 7, 14 or 30 days");
  return { ok: true };
}

/** The most a bill's client contact (an email, a phone number, a handle) may hold. */
export const INVOICE_CONTACT_MAX = 120;

/** Readable invoice numbers per creator: TSG-B-0001, TSG-B-0002, … */
export function invoiceNumber(n: number): string {
  return `TSG-B-${String(n).padStart(4, "0")}`;
}

export type InvoiceState = "open" | "paying" | "paid" | "overdue" | "void";

/** What an invoice shows: paid wins; then a payment in flight; past its due date it is overdue. */
export function invoiceState(f: { paid: boolean; voided: boolean; paymentInFlight: boolean; dueAt: number; now: number }): InvoiceState {
  if (f.paid) return "paid";
  if (f.voided) return "void";
  if (f.paymentInFlight) return "paying";
  return f.now > f.dueAt ? "overdue" : "open";
}

/** A membership (design board C_EditClub): a monthly price and what members get. */
export interface MembershipConfig {
  readonly price: bigint;
  readonly perks: readonly string[];
  readonly description: string;
}

export const MEMBERSHIP_MAX_PERKS = 6;
/** Renewal opens this long before a month ends… */
export const RENEW_OPENS_MS = 3 * 86_400_000;
/** …and a member keeps their perks this long after it ends, to approve late. */
export const RENEW_GRACE_MS = 3 * 86_400_000;

export function defaultMembershipConfig(): MembershipConfig {
  return { price: 10n * SHANNONS_PER_CKB, perks: ["A members-only post each month"], description: "" };
}

export function validateMembershipConfig(c: MembershipConfig, symbol = "CKB"): Check {
  if (c.price < TIP_MIN || c.price > TIP_MAX) return fail("price", `The monthly price is between 1 and 100,000 ${symbol}`);
  if (c.perks.length === 0 || c.perks.length > MEMBERSHIP_MAX_PERKS) return fail("perks", `List between 1 and ${MEMBERSHIP_MAX_PERKS} things members get`);
  if (c.perks.some((p) => p.trim().length === 0 || p.length > 100)) return fail("perks", "Describe each perk in up to 100 characters");
  if (c.description.length > GROUP_ORDER_DESCRIPTION_MAX) return fail("description", `Keep the description under ${GROUP_ORDER_DESCRIPTION_MAX + 1} characters`);
  return { ok: true };
}

export function membershipConfigToJson(c: MembershipConfig): Record<string, unknown> {
  return { price: c.price.toString(), perks: [...c.perks], description: c.description };
}

export function membershipConfigFromJson(raw: unknown): MembershipConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.price !== "string" || !/^[0-9]{1,30}$/.test(r.price) || !Array.isArray(r.perks) || !r.perks.every((p) => typeof p === "string") || typeof r.description !== "string") return null;
  return { price: BigInt(r.price), perks: r.perks as string[], description: r.description };
}

/** One calendar month later, kept on the same day where the month allows (Jan 31 → Feb 28). */
export function addMonth(ms: number): number {
  const d = new Date(ms);
  const day = d.getUTCDate();
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, last));
  return next.getTime();
}

export type MembershipState = "joining" | "active" | "renew_due" | "grace" | "lapsed" | "cancelled";

/**
 * Where a membership stands (LLD §5.4). Perks hold while active, while renewal is due and through
 * the grace days; a member who stopped renewing keeps them until the paid month ends.
 */
export function membershipState(f: { everPaid: boolean; cancelled: boolean; periodEnd: number; now: number }): MembershipState {
  if (!f.everPaid) return "joining";
  if (f.cancelled) return f.now < f.periodEnd ? "cancelled" : "lapsed";
  if (f.now >= f.periodEnd + RENEW_GRACE_MS) return "lapsed";
  if (f.now >= f.periodEnd) return "grace";
  if (f.now >= f.periodEnd - RENEW_OPENS_MS) return "renew_due";
  return "active";
}

export function hasPerks(s: MembershipState): boolean {
  return s === "active" || s === "renew_due" || s === "grace" || s === "cancelled";
}

/** A renewal continues the month that is ending; after the grace days it starts a fresh month. */
export function nextPeriodEnd(currentEnd: number | null, paidAt: number): number {
  if (currentEnd !== null && paidAt < currentEnd + RENEW_GRACE_MS) return addMonth(currentEnd);
  return addMonth(paidAt);
}

/** A split (design board C_EditSplit): collaborators' shares of what a block earns, in basis points. */
export interface SplitShare { readonly userId: string; readonly basisPoints: number }
export const SPLIT_MAX_COLLABORATORS = 5;

export function validateSplit(shares: readonly SplitShare[], ownerId: string): Check {
  if (shares.length === 0 || shares.length > SPLIT_MAX_COLLABORATORS) return fail("shares", `Split with 1 to ${SPLIT_MAX_COLLABORATORS} people`);
  if (shares.some((s) => s.userId === ownerId)) return fail("shares", "You keep what isn't shared; don't add yourself");
  if (new Set(shares.map((s) => s.userId)).size !== shares.length) return fail("shares", "Each person appears once");
  if (shares.some((s) => !Number.isInteger(s.basisPoints) || s.basisPoints < 100 || s.basisPoints > 10_000)) return fail("shares", "Each share is between 1% and 100%, in steps of 0.01%");
  if (shares.reduce((t, s) => t + s.basisPoints, 0) > 10_000) return fail("shares", "Shares add up to more than 100%");
  return { ok: true };
}

/**
 * What each collaborator receives from one payment's net amount (LLD §6.6): floor(net × bp / 10000).
 * The owner keeps the rest, rounding included, so the parts always add up to the net exactly.
 */
export function splitAmounts(net: bigint, shares: readonly SplitShare[]): { payouts: Array<{ userId: string; amount: bigint }>; ownerKeeps: bigint } {
  const payouts = shares.map((s) => ({ userId: s.userId, amount: (net * BigInt(s.basisPoints)) / 10_000n }));
  return { payouts, ownerKeeps: net - payouts.reduce((t, p) => t + p.amount, 0n) };
}

/** Pay as you go (design board C_EditMetered): a story in chapters, paid one chapter at a time. */
export interface MeteredChapter { readonly assetId: string; readonly title: string; readonly durationMs: number; readonly bytes: number }
export interface MeteredConfig {
  readonly pricePerChapter: bigint;
  readonly chapters: readonly MeteredChapter[];
  /** The first chapter plays free, as a taste. */
  readonly firstFree: boolean;
  /** The first chapter's content key when it is free: anyone may open it. */
  readonly freeKey: string | null;
  readonly kind: "audio" | "video";
  readonly description: string;
}

export const METERED_MAX_CHAPTERS = 60;

export function defaultMeteredConfig(): MeteredConfig {
  return { pricePerChapter: 1n * SHANNONS_PER_CKB, chapters: [], firstFree: true, freeKey: null, kind: "audio", description: "" };
}

export function validateMeteredConfig(c: MeteredConfig, { requireChapters }: { requireChapters: boolean }, symbol = "CKB"): Check {
  if (c.pricePerChapter < TIP_MIN || c.pricePerChapter > 1_000n * SHANNONS_PER_CKB) return fail("pricePerChapter", `A chapter costs between 1 and 1,000 ${symbol}`);
  if (c.chapters.length > METERED_MAX_CHAPTERS) return fail("chapters", `At most ${METERED_MAX_CHAPTERS} chapters`);
  if (requireChapters && c.chapters.length < 2) return fail("chapters", "Add at least two chapters");
  if (c.chapters.some((ch) => ch.title.trim().length === 0 || ch.title.length > 80)) return fail("chapters", "Name each chapter in up to 80 characters");
  if (c.description.length > GROUP_ORDER_DESCRIPTION_MAX) return fail("description", `Keep the description under ${GROUP_ORDER_DESCRIPTION_MAX + 1} characters`);
  return { ok: true };
}

export function meteredConfigToJson(c: MeteredConfig): Record<string, unknown> {
  return { pricePerChapter: c.pricePerChapter.toString(), chapters: c.chapters.map((ch) => ({ ...ch })), firstFree: c.firstFree, freeKey: c.freeKey, kind: c.kind, description: c.description };
}

export function meteredConfigFromJson(raw: unknown): MeteredConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.pricePerChapter !== "string" || !/^[0-9]{1,30}$/.test(r.pricePerChapter) || !Array.isArray(r.chapters) || typeof r.firstFree !== "boolean"
    || !(r.freeKey === null || typeof r.freeKey === "string") || (r.kind !== "audio" && r.kind !== "video") || typeof r.description !== "string") return null;
  const chapters: MeteredChapter[] = [];
  for (const ch of r.chapters as Array<Record<string, unknown>>) {
    if (typeof ch?.assetId !== "string" || typeof ch.title !== "string" || typeof ch.durationMs !== "number" || typeof ch.bytes !== "number") return null;
    chapters.push({ assetId: ch.assetId, title: ch.title, durationMs: ch.durationMs, bytes: ch.bytes });
  }
  return { pricePerChapter: BigInt(r.pricePerChapter), chapters, firstFree: r.firstFree, freeKey: r.freeKey as string | null, kind: r.kind, description: r.description };
}

/**
 * Should the player buy the next chapter now? Only when it exists, isn't paid yet, is coming up
 * soon, and buying it stays within the listener's own spend cap.
 */
export function shouldBuyNext(f: { nextIndex: number; chapters: number; nextIsPaid: boolean; secondsLeftInCurrent: number; spent: bigint; price: bigint; cap: bigint; leadSeconds?: number }): boolean {
  if (f.nextIndex >= f.chapters || f.nextIsPaid) return false;
  if (f.secondsLeftInCurrent > (f.leadSeconds ?? 8)) return false;
  return f.spent + f.price <= f.cap;
}

/** Access for apps and AI agents (design board C_EditApi): a tiny price per request. */
export type ApiScope = "catalogue" | "stock" | "group_orders";
export interface ApiAccessConfig { readonly pricePerRequest: bigint; readonly scopes: readonly ApiScope[]; readonly description: string }

export const API_MIN_PRICE = SHANNONS_PER_CKB / 100n;
export const API_SCOPES: readonly ApiScope[] = ["catalogue", "stock", "group_orders"];

export function defaultApiAccessConfig(): ApiAccessConfig {
  return { pricePerRequest: SHANNONS_PER_CKB / 10n, scopes: ["catalogue", "stock"], description: "" };
}

export function validateApiAccessConfig(c: ApiAccessConfig, symbol = "CKB"): Check {
  if (c.pricePerRequest < API_MIN_PRICE || c.pricePerRequest > 100n * SHANNONS_PER_CKB) return fail("pricePerRequest", `A request costs between 0.01 and 100 ${symbol}`);
  if (c.scopes.length === 0 || c.scopes.some((s) => !API_SCOPES.includes(s)) || new Set(c.scopes).size !== c.scopes.length) return fail("scopes", "Choose what apps can read");
  if (c.description.length > GROUP_ORDER_DESCRIPTION_MAX) return fail("description", `Keep the description under ${GROUP_ORDER_DESCRIPTION_MAX + 1} characters`);
  return { ok: true };
}

export function apiAccessConfigToJson(c: ApiAccessConfig): Record<string, unknown> {
  return { pricePerRequest: c.pricePerRequest.toString(), scopes: [...c.scopes], description: c.description };
}

export function apiAccessConfigFromJson(raw: unknown): ApiAccessConfig | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.pricePerRequest !== "string" || !/^[0-9]{1,30}$/.test(r.pricePerRequest) || !Array.isArray(r.scopes) || typeof r.description !== "string") return null;
  return { pricePerRequest: BigInt(r.pricePerRequest), scopes: r.scopes as ApiScope[], description: r.description };
}

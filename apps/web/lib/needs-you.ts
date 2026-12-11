import type { AssetId } from "@tsunagu/core";

/** One thing only the creator can do, with the action itself (creator audit P1-6: "Confirm", not "Open"). */
export interface NeedsYouRow {
  key: string;
  title: string;
  /** What it is and by when, in a line. */
  detail: string;
  action: string;
  href: string;
  /** Shannons (decimal) and asset, when money depends on it. */
  amount: string | null;
  assetId: AssetId;
  /** ISO time it must be done by; null for something with no deadline (an order to send). */
  deadline: string | null;
}

interface AskIn { id: string; kind: string; question: string; deadline: string; price: string; assetId: AssetId; waiting: boolean }
interface OrderIn { id: string; kind: "group_order" | "goal" | "ask"; title: string; status: string; deadline: string; heldAmount: string; assetId: AssetId; joined: number }

const VERB: Record<string, string> = { booking: "Mark done", commission: "Deliver", question: "Answer" };
const NOUN: Record<string, string> = { booking: "A booking", commission: "A commission", question: "A question" };

/**
 * Everything waiting on the creator, soonest deadline first: a full order or reached goal to confirm
 * (it refunds itself if she doesn't), each paid question, commission or booking to deliver, and paid
 * shop orders to send. Money waiting to be accepted has its own card (WaitingAlert).
 */
export function needsYou(input: { asks: readonly AskIn[]; orders: readonly OrderIn[]; ordersToSend: number; now: number }): NeedsYouRow[] {
  const rows: NeedsYouRow[] = [];
  for (const o of input.orders) {
    if (o.kind === "ask" || o.status !== "filled" || Date.parse(o.deadline) <= input.now) continue;
    rows.push({
      key: `order-${o.id}`, title: o.title,
      detail: o.kind === "goal" ? "Goal reached: confirm to charge every supporter" : `Full with ${o.joined}: confirm to charge everyone`,
      action: "Confirm", href: `/home/orders/${o.id}`, amount: o.heldAmount, assetId: o.assetId, deadline: o.deadline,
    });
  }
  for (const q of input.asks) {
    const text = q.question.length > 60 ? `${q.question.slice(0, 60)}…` : q.question;
    rows.push({
      key: `ask-${q.id}`, title: `${NOUN[q.kind] ?? "A question"}: “${text}”`,
      detail: q.waiting ? "Paid while you were away: open it to accept the money" : "Held until you deliver",
      action: VERB[q.kind] ?? "Answer", href: `/asks/${q.id}`, amount: q.price, assetId: q.assetId, deadline: q.deadline,
    });
  }
  rows.sort((a, b) => Date.parse(a.deadline as string) - Date.parse(b.deadline as string));
  if (input.ordersToSend > 0) {
    rows.push({
      key: "shop-orders", title: input.ordersToSend === 1 ? "1 shop order to send" : `${input.ordersToSend} shop orders to send`,
      detail: "Paid: mark each one sent, with a tracking note", action: "Send", href: "/home/shop-orders", amount: null, assetId: "ckb", deadline: null,
    });
  }
  return rows;
}

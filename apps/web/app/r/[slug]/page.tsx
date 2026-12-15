import { ogImagePath, previewMetadata } from "@/lib/preview";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { shopExtrasForRequest } from "@/lib/shop-quote";
import { orderLocalPrices } from "@/lib/order-local-db";
import { orderCreatorPrice } from "@/lib/order-local";
import { CreatorMoney } from "../../_ui/CreatorMoney";
import { notFound } from "next/navigation";
import { and, eq, ne } from "drizzle-orm";
import { assetOf, formatAmount } from "@tsunagu/core";
import { campaignParticipants, campaigns, lightningOrders, messages, paymentRequests, receipts, users } from "@tsunagu/db";
import { currentUser, db, log, pocketSettings } from "@/lib/server";
import { keepsakeItemTitle, keepsakeView } from "@/lib/keepsakes";
import { Keepsake } from "./Keepsake";
import { payoutsFor } from "@/lib/splits";
import { LocalPrice, type Rates } from "../../_ui/LocalPrice";
import { ShareButton } from "../../[handle]/ShareButton";
import { ICONS as RECEIPT } from "../../_boards/V3Receipt";
import { fillPattern, Svg } from "../../_ui/Svg";
import { ReceiptCheck } from "./ReceiptCheck";
import { LocalTime } from "../../_ui/LocalTime";
import { itemBought } from "@/lib/receipt-item";
import { liveItemFor } from "@/lib/fan";
import { refundView } from "@/lib/refunds";
import { RefundPanel } from "../../_ui/RefundPanel";
import { rp } from "@/lib/server";

/** A receipt previews in the chat it is shared in, and is never indexed (ADR-197). */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(slug)) return { title: "Receipt", robots: { index: false } };
  const [r] = await db.select({ payee: receipts.payeeHandle, summary: receipts.summary, asset: paymentRequests.assetId, status: paymentRequests.status })
    .from(receipts).innerJoin(paymentRequests, eq(receipts.paymentRequestId, paymentRequests.id)).where(eq(receipts.publicSlug, slug));
  if (!r) return { title: "Receipt", robots: { index: false } };
  const amount = formatAmount(BigInt((r.summary as { amount: string }).amount), assetOf(r.asset));
  return previewMetadata({ title: `Receipt: ${r.payee} received ${amount}`, description: r.status === "refunded" ? "Paid on Tsunagu, then returned in full." : "Paid on Tsunagu over Fiber. Open it to check it against the payment.",
    path: `/r/${slug}`, image: ogImagePath("receipt", { s: slug }), index: false });
}


/** A public receipt (design board V3Receipt). Anyone with the link can open it. */
export default async function ReceiptPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(slug)) notFound();
  const [r] = await db.select().from(receipts).where(eq(receipts.publicSlug, slug));
  if (!r) notFound();
  const [note] = await db.select({ body: messages.body, public: messages.public, hiddenAt: messages.hiddenAt, reply: messages.reply }).from(messages).where(eq(messages.paymentRequestId, r.paymentRequestId));
  const s = r.summary as { amount: string; fee: string; paidAt: string; purpose?: string };
  const payouts = await payoutsFor(r.paymentRequestId);
  // What CKB was worth when this payment was asked for: shown in the reader's own money.
  const [q] = await db.select({ quote: paymentRequests.quote, assetId: paymentRequests.assetId, paymentHash: paymentRequests.paymentHash, blockId: paymentRequests.blockId, status: paymentRequests.status, payerUserId: paymentRequests.payerUserId }).from(paymentRequests).where(eq(paymentRequests.id, r.paymentRequestId));
  // A group order or goal share has a public fill proof; a question's hold is private (no proof).
  const [order] = await db.select({ campaignId: campaigns.id, attestation: campaigns.attestation }).from(campaignParticipants)
    .innerJoin(campaigns, eq(campaignParticipants.campaignId, campaigns.id))
    .where(and(eq(campaignParticipants.paymentRequestId, r.paymentRequestId), ne(campaigns.kind, "ask")));
  // The person paid is named as their page names them now; the handle is only their link.
  const [payee] = await db.select({ name: users.displayName }).from(users).where(eq(users.handle, r.payeeHandle));
  const payeeName = payee?.name || r.payeeHandle;
  const quote = (q?.quote ?? null) as Rates | null;
  const asset = assetOf(q?.assetId);
  const total = BigInt(s.amount) + BigInt(s.fee);
  // Keeping it on chain (PLAN 10.4): read from the chain, so a slow node never blocks the receipt.
  const viewer = await currentUser();
  const keepsake = await keepsakeView(slug, viewer?.id ?? null).catch((e: unknown) => { log.error("keepsake_view_failed", { error: String(e) }); return null; });
  const walletKinds = pocketSettings.network === "dev" ? ["dev" as const] : pocketSettings.network === "mainnet" ? ["joyid" as const] : ["joyid" as const, ...(pocketSettings.testWallet ? ["test-key" as const] : [])];
  // A sale its creator refunded in full (ADR-190): the receipt says so, and the two people in it see the refund.
  const refunded = q?.status === "refunded";
  const refund = viewer && s.purpose !== "refund" ? await refundView(r.paymentRequestId, viewer.id) : null;
  const refundRole = refund && viewer ? (viewer.handle === r.payeeHandle ? "creator" as const : "payer" as const) : null;
  const item = await itemBought({ id: r.paymentRequestId, purpose: s.purpose ?? "tip", blockId: q?.blockId ?? null });
  // The payer reading their own receipt (F-15): it speaks to them, and leads back to what they bought (F-10).
  const isPayer = Boolean(viewer && q?.payerUserId && viewer.id === q.payerUserId);
  const live = isPayer ? await liveItemFor({ id: r.paymentRequestId, purpose: s.purpose ?? "tip", blockId: q?.blockId ?? null }, r.payeeHandle) : null;
  // An app pays from its own Fiber node, and Tsunagu's 1% is charged there as routing: what it took
  // is up to the app's node's fee settings, capped at the fee budget the quote offered. Only the cap
  // is known here, so it is named as one (QA area E, finding 7: "Paid 0.1" while the app paid 0.09999).
  const byApp = s.purpose === "api_call";
  // Paid with Bitcoin Lightning (PLAN 10.1): the fan's wallet paid the sats plus the bridge's fee,
  // and the payment's hash is what the fan's wallet proves it with (its preimage hashes to it).
  const [ln] = await db.select({ total: lightningOrders.amountSats, fee: lightningOrders.feeSats, priceAsset: lightningOrders.priceAsset, priceAmount: lightningOrders.priceAmount })
    .from(lightningOrders).where(eq(lightningOrders.paymentRequestId, r.paymentRequestId));
  const rows: Array<[string, ReactNode]> = ln ? [
    ["Item", item],
    ["Priced at", formatAmount(ln.priceAmount, assetOf(ln.priceAsset))],
    ["Paid with Lightning", formatAmount(ln.total, "wbtc")],
    ["Lightning bridge fee", formatAmount(ln.fee, "wbtc")],
    ["Payment hash", <code key="h" style={{ fontSize: 11, wordBreak: "break-all" }} data-testid="receipt-hash">{q?.paymentHash}</code>],
  ] : [
    ["Item", item],
    ["Paid", byApp ? `At most ${formatAmount(total, asset)}` : formatAmount(total, asset)],
    ["Tsunagu fee", byApp ? `At most ${formatAmount(BigInt(s.fee), asset)}, as routing` : formatAmount(BigInt(s.fee), asset)],
    // The payer sees it is them, and how others see them (fan audit F-15).
    ["From", isPayer ? (r.payerLabel === "Someone" ? "You (shown to others without your name)" : `You (${r.payerLabel})`) : r.payerLabel],
    ["To", payeeName],
    // In the reader's own time zone (ADR-49).
    ["Time", <LocalTime key="t" iso={new Date(s.paidAt).toISOString()} style="fullDateTime" />],
    ["Receipt no.", <code key="no" className="receipt-no">{slug}</code>],
  ];
  // A shop order's choice and discount code (ADR-220, ADR-221). The code's name is shown only to the
  // two people in the sale; anyone else reading the receipt sees that a code took the amount off.
  const extras = s.purpose === "shop_item" ? await shopExtrasForRequest(r.paymentRequestId) : null;
  if (extras) {
    const at = rows.findIndex(([k]) => k === "Item") + 1;
    const inSale = isPayer || viewer?.handle === r.payeeHandle;
    const pricedIn = ln ? assetOf(ln.priceAsset) : asset;
    const added: Array<[string, ReactNode]> = [];
    if (extras.variantLabel) added.push(["Choice", <span key="v" data-testid="receipt-variant">{extras.variantLabel}</span>]);
    if (extras.discountCode && extras.discountAmount && extras.listTotal) {
      added.push(["Before discount", formatAmount(BigInt(extras.listTotal), pricedIn)]);
      added.push([inSale ? `Code ${extras.discountCode}` : "Discount code", <span key="d" data-testid="receipt-discount">−{formatAmount(BigInt(extras.discountAmount), pricedIn)}</span>]);
    }
    rows.splice(at, 0, ...added);
  }
  // A group order or goal priced in the organizer's own money (ADR-223): her price, and the amount it was fixed at.
  if ((s.purpose === "group_order" || s.purpose === "goal") && q?.blockId) {
    const own = (await orderLocalPrices([q.blockId])).get(q.blockId) ?? null;
    const price = orderCreatorPrice(own, s.purpose === "goal" ? "minShare" : "unitPrice");
    if (price) rows.splice(rows.findIndex(([k]) => k === "Item") + 1, 0, [s.purpose === "goal" ? "Smallest share as set" : "Price as set", <span key="own" data-testid="receipt-own-money"><CreatorMoney price={price} />, fixed in {asset.toUpperCase()} when it opened</span>]);
  }
  if (ln) rows.push(["From", r.payerLabel === "Someone" ? "A Lightning wallet" : r.payerLabel], ["To", payeeName],
    ["Time", <LocalTime key="t" iso={new Date(s.paidAt).toISOString()} style="fullDateTime" />], ["Receipt no.", <code key="no" className="receipt-no">{slug}</code>]);
  return (
    <div className="phone receipt-page">
      <Svg svg={fillPattern(RECEIPT[0])} />
      <header className="receipt-top">
        <Link href={`/${r.payeeHandle}`} aria-label={`Back to ${payeeName}'s page`} className="round-btn press"><Svg svg={RECEIPT[1]} /></Link>
        <span style={{ fontWeight: 900, fontSize: 15 }}>Receipt</span>
      </header>
      <article className="ticket">
        <Svg svg={RECEIPT[2]} />
        <div className="ticket-body">
          {refunded ? <div className="hanko" aria-label="Returned" data-testid="receipt-refunded"><span className="display">Returned</span><span lang="ja">返金済</span></div> : <div className="hanko" aria-label="Paid"><span className="display">Paid</span><span lang="ja">支払済</span></div>}
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}><Svg svg={RECEIPT[3]} /><span className="ticket-kicker">Tsunagu receipt <span lang="ja">領収書</span></span></div>
          <p className="ticket-sub">{isPayer && !ln ? "You paid" : `${payeeName} received`}</p>
          {isPayer && !ln
            ? <>
              <h1 className="display ticket-amount" data-testid="receipt-paid">{formatAmount(total, asset)}</h1>
              <p className="ticket-sub">{payeeName} received <span data-testid="receipt-amount">{formatAmount(BigInt(s.amount), asset)}</span> after Tsunagu&apos;s fee</p>
            </>
            : <h1 className="display ticket-amount" data-testid="receipt-amount">{formatAmount(BigInt(s.amount), asset)}</h1>}
          {/* CKB's worth moves, so its rate at the time is named; RUSD is pegged to the dollar. */}
          {quote && asset === "wbtc"
            ? <p className="ticket-sub" data-testid="receipt-local"><LocalPrice shannons={BigInt(s.amount)} rates={quote} asset={asset} prefix="Worth " /> when paid, at {quote.source}&apos;s rate. Paid in Bitcoin over Lightning; received as wBTC.</p>
            : quote && (asset === "rusd"
            ? <p className="ticket-sub" data-testid="receipt-local"><LocalPrice shannons={BigInt(s.amount)} rates={quote} asset={asset} prefix="Worth " suffix="." /> One RUSD is pegged to one US dollar.</p>
            : <p className="ticket-sub" data-testid="receipt-local"><LocalPrice shannons={BigInt(s.amount)} rates={quote} asset={asset} prefix="Worth " /> when paid, at {quote.source}&apos;s rate</p>)}
          {byApp && <p className="ticket-sub" data-testid="receipt-app-fee">An app paid {payeeName}&apos;s {formatAmount(BigInt(s.amount), asset)} plus a routing fee its own node chose, never more than {formatAmount(BigInt(s.fee), asset)}.</p>}
          <hr />
          {rows.map(([k, v]) => <div key={k} className="ticket-row"><span>{k}</span><strong>{v}</strong></div>)}
          {payouts.length > 0 && (
            <div data-testid="receipt-split" style={{ display: "grid", gap: 6 }}>
              <hr />
              <span className="ticket-kicker">Split between {payouts.length + 1}</span>
              <div className="ticket-row"><span>{payeeName} keeps</span><strong>{formatAmount(BigInt(s.amount) - payouts.reduce((t, p) => t + BigInt(p.amount), 0n), asset)}</strong></div>
              {payouts.map((p) => (
                <div key={p.id} className="ticket-row" data-testid="receipt-share" data-status={p.status}>
                  <span>{p.name} · {p.basisPoints / 100}%</span>
                  <strong>{formatAmount(BigInt(p.amount), p.assetId)} · {p.status === "paid" ? "Paid" : p.inFlight ? "On its way" : "Waiting to send"}</strong>
                </div>
              ))}
              <span style={{ fontSize: 12, color: "var(--sub)" }}>Each share is sent on its own and arrives less Tsunagu's 1% fee.</span>
            </div>
          )}
        </div>
        <div className="ticket-tear" aria-hidden="true"><span /><span /><i /></div>
        <ReceiptCheck {...(order?.attestation ? { kind: "order" as const, campaignId: order.campaignId, paymentHash: q?.paymentHash ?? "" } : { kind: "record" as const })} />
        {note?.public && !note.hiddenAt && (
          <>
            <div className="ticket-tear" aria-hidden="true"><span /><span /><i /></div>
            <div className="ticket-note"><span className="ticket-kicker">{isPayer ? "Your note" : r.payerLabel === "Anonymous" || r.payerLabel === "Someone" ? "The note" : `${r.payerLabel}'s note`}</span><p>{note.body}</p>{note.reply && <p className="wall-reply" data-testid="receipt-reply"><span className="who">{payeeName} replied</span>{note.reply}</p>}</div>
          </>
        )}
        <Svg svg={RECEIPT[5]} />
      </article>
      {refund && refundRole && (refundRole === "creator" || refund.state !== "none") && (
        <section className="receipt-refund" aria-label="Refund" style={{ display: "grid", gap: 8, margin: "0 30px", position: "relative" }}>
          <RefundPanel view={refund} role={refundRole} {...(refundRole === "creator" ? { settings: pocketSettings, rpId: rp.id } : {})} />
        </section>
      )}
      {keepsake?.enabled && keepsake.kind && <Keepsake slug={slug} initial={keepsake} walletKinds={walletKinds} itemName={keepsakeItemTitle(keepsake.kind)} />}
      <img src="/art/boardv3receipt-1.svg" alt="" className="receipt-art" />
      <div className="receipt-actions">
        {live && <Link href={live.href} className="btn" data-testid="receipt-live-item">{live.label}</Link>}
        <ShareButton name={`Receipt for ${payeeName}`} icon={RECEIPT[6]} label="Share receipt" wide />
        {viewer && viewer.handle !== r.payeeHandle && <Link href="/purchases" className="btn second" data-testid="receipt-purchases">My purchases</Link>}
        <Link href={`/${r.payeeHandle}`} className="btn second">Done</Link>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { formatCkb } from "@tsunagu/core";
import { messages, receipts } from "@tsunagu/db";
import { db } from "@/lib/server";
import { ShareButton } from "../../[handle]/ShareButton";
import { ICONS as RECEIPT } from "../../_boards/V3Receipt";
import { fillPattern, Svg } from "../../_ui/Svg";

export const metadata: Metadata = { title: "Receipt" };

const TIME = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC", timeZoneName: "short" });

/** A public receipt (design board V3Receipt). Anyone with the link can open it. */
export default async function ReceiptPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(slug)) notFound();
  const [r] = await db.select().from(receipts).where(eq(receipts.publicSlug, slug));
  if (!r) notFound();
  const [note] = await db.select({ body: messages.body, public: messages.public }).from(messages).where(eq(messages.paymentRequestId, r.paymentRequestId));
  const s = r.summary as { amount: string; fee: string; paidAt: string };
  const total = BigInt(s.amount) + BigInt(s.fee);
  const rows: Array<[string, string]> = [
    ["Item", "Treat"],
    ["Paid", `${formatCkb(total)} CKB`],
    ["Tsunagu fee", `${formatCkb(BigInt(s.fee))} CKB`],
    ["From", r.payerLabel],
    ["To", `tsunagu/${r.payeeHandle}`],
    ["Time", TIME.format(new Date(s.paidAt))],
    ["Receipt no.", slug],
  ];
  return (
    <div className="phone receipt-page">
      <Svg svg={fillPattern(RECEIPT[0])} />
      <header className="receipt-top">
        <Link href={`/${r.payeeHandle}`} aria-label={`Back to ${r.payeeHandle}'s page`} className="round-btn press"><Svg svg={RECEIPT[1]} /></Link>
        <span style={{ fontWeight: 900, fontSize: 15 }}>Receipt</span>
      </header>
      <article className="ticket">
        <Svg svg={RECEIPT[2]} />
        <div className="ticket-body">
          <div className="hanko" aria-label="Paid"><span className="display">Paid</span><span lang="ja">支払済</span></div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}><Svg svg={RECEIPT[3]} /><span className="ticket-kicker">Tsunagu receipt <span lang="ja">領収書</span></span></div>
          <p className="ticket-sub">{r.payeeHandle} received</p>
          <h1 className="display ticket-amount" data-testid="receipt-amount">{formatCkb(BigInt(s.amount))} CKB</h1>
          <hr />
          {rows.map(([k, v]) => <div key={k} className="ticket-row"><span>{k}</span><strong>{v}</strong></div>)}
        </div>
        {note?.public && (
          <>
            <div className="ticket-tear" aria-hidden="true"><span /><span /><i /></div>
            <div className="ticket-note"><span className="ticket-kicker">Their note</span><p>{note.body}</p></div>
          </>
        )}
        <Svg svg={RECEIPT[5]} />
      </article>
      <img src="/art/boardv3receipt-1.svg" alt="" className="receipt-art" />
      <div className="receipt-actions">
        <ShareButton name={`Receipt for tsunagu/${r.payeeHandle}`} icon={RECEIPT[6]} label="Share receipt" wide />
        <Link href={`/${r.payeeHandle}`} className="btn second">Done</Link>
      </div>
    </div>
  );
}

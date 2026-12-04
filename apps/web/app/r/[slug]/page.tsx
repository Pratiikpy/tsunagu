import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { formatCkb } from "@tsunagu/core";
import { messages, receipts } from "@tsunagu/db";
import { db } from "@/lib/server";

export const metadata: Metadata = { title: "Receipt" };

export default async function ReceiptPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(slug)) notFound();
  const [r] = await db.select().from(receipts).where(eq(receipts.publicSlug, slug));
  if (!r) notFound();
  const [note] = await db.select({ body: messages.body, public: messages.public }).from(messages).where(eq(messages.paymentRequestId, r.paymentRequestId));
  const s = r.summary as { amount: string; fee: string; paidAt: string };
  return (
    <div className="phone">
      <main className="body">
        <span className="pill ok" style={{ alignSelf: "flex-start" }}>Paid</span>
        <h1 className="title">{r.payerLabel} sent tsunagu/{r.payeeHandle} a treat</h1>
        <div className="card" style={{ borderStyle: "dashed", boxShadow: "none" }}>
          <span className="label">{r.payeeHandle} received</span>
          <span className="display" style={{ fontSize: 28 }} data-testid="receipt-amount">{formatCkb(BigInt(s.amount))} CKB</span>
          <span className="lead" style={{ color: "var(--sub)" }}>Fee {formatCkb(BigInt(s.fee))} CKB · {new Date(s.paidAt).toUTCString()}</span>
        </div>
        {note?.public && <div className="card"><span className="label">Their note</span><p className="lead">{note.body}</p></div>}
      </main>
    </div>
  );
}

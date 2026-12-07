import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { assetOf, invoiceState, type AssetId, type InvoiceState } from "@tsunagu/core";
import { invoices, paymentRequests, receipts, users } from "@tsunagu/db";
import { db, payments } from "./server";

export interface InvoiceView {
  id: string; slug: string; number: string; client: string; title: string; note: string | null;
  lines: Array<{ description: string; quantity: number; unitPrice: string }>; total: string;
  /** What the invoice is paid in. */
  assetId: AssetId;
  createdAt: string; dueAt: string; paidAt: string | null; state: InvoiceState; receipt: string | null;
  issuerId: string; issuerHandle: string; issuerName: string; payerId: string | null;
  /** How the creator reaches the client: for the creator's own screens only, never on the bill (null there). */
  contact: string | null;
}

type Row = typeof invoices.$inferSelect;

/** Recompute an invoice from its payment's hub state, record a payment the first time it lands. */
async function settle(row: Row): Promise<{ row: Row; inFlight: boolean; receipt: string | null }> {
  if (!row.paymentRequestId || row.status !== "open") {
    const [r] = row.paymentRequestId ? await db.select({ slug: receipts.publicSlug }).from(receipts).where(eq(receipts.paymentRequestId, row.paymentRequestId)) : [];
    return { row, inFlight: false, receipt: r?.slug ?? null };
  }
  const status = await payments.reconcile(row.paymentRequestId).catch(() => null);
  const [req] = await db.select({ status: paymentRequests.status, payer: paymentRequests.payerUserId, expiresAt: paymentRequests.expiresAt }).from(paymentRequests).where(eq(paymentRequests.id, row.paymentRequestId));
  if ((status ?? req?.status) === "paid") {
    const [updated] = await db.update(invoices).set({ status: "paid", paidAt: new Date(), payerUserId: req?.payer ?? null })
      .where(and(eq(invoices.id, row.id), eq(invoices.status, "open"))).returning();
    const [r] = await db.select({ slug: receipts.publicSlug }).from(receipts).where(eq(receipts.paymentRequestId, row.paymentRequestId));
    return { row: updated ?? row, inFlight: false, receipt: r?.slug ?? null };
  }
  const inFlight = Boolean(req && ["open", "waiting", "held"].includes(req.status) && req.expiresAt > new Date());
  return { row, inFlight, receipt: null };
}

async function toView(row: Row, forIssuer: boolean): Promise<InvoiceView> {
  const s = await settle(row);
  const [issuer] = await db.select({ handle: users.handle, name: users.displayName }).from(users).where(eq(users.id, row.issuerUserId));
  const r = s.row;
  return {
    id: r.id, slug: r.slug, number: `TSG-B-${String(r.number).padStart(4, "0")}`, client: r.clientLabel, title: r.title, note: r.note,
    lines: r.lines as InvoiceView["lines"], total: r.total.toString(), assetId: assetOf(r.assetId), createdAt: r.createdAt.toISOString(), dueAt: r.dueAt.toISOString(),
    paidAt: r.paidAt?.toISOString() ?? null, receipt: s.receipt,
    state: invoiceState({ paid: r.status === "paid", voided: r.status === "void", paymentInFlight: s.inFlight, dueAt: r.dueAt.getTime(), now: Date.now() }),
    issuerId: r.issuerUserId, issuerHandle: issuer?.handle ?? "", issuerName: issuer?.name || issuer?.handle || "", payerId: r.payerUserId,
    contact: forIssuer ? r.clientContact : null,
  };
}

export async function invoiceBySlug(slug: string): Promise<InvoiceView | null> {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(slug)) return null;
  const [row] = await db.select().from(invoices).where(eq(invoices.slug, slug));
  return row ? toView(row, false) : null;
}

export async function invoiceForIssuer(issuerId: string, id: string): Promise<InvoiceView | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [row] = await db.select().from(invoices).where(and(eq(invoices.id, id), eq(invoices.issuerUserId, issuerId)));
  return row ? toView(row, true) : null;
}

export async function invoicesFor(issuerId: string): Promise<InvoiceView[]> {
  const rows = await db.select().from(invoices).where(eq(invoices.issuerUserId, issuerId)).orderBy(desc(invoices.createdAt)).limit(200);
  return Promise.all(rows.map((r) => toView(r, true)));
}

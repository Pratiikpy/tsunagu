import { randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { INVOICE_CONTACT_MAX, invoiceTotal, parseCkb, validateInvoiceDraft, type InvoiceLine } from "@tsunagu/core";
import { invoices } from "@tsunagu/db";
import { activePocket } from "@/lib/payments";
import { db, jsonError, pocketSettings, requireUser } from "@/lib/server";

const DAY_MS = 86_400_000;

/** Create an invoice (C_NewInvoice). Its pay link carries an unguessable slug. */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  if (!(await activePocket(user.id))) return jsonError(409, "Set up your pocket first: that is where invoices are paid");
  const body = (await request.json().catch(() => null)) as { client?: unknown; contact?: unknown; title?: unknown; note?: unknown; dueDays?: unknown; lines?: unknown; asset?: unknown } | null;
  if (!body || typeof body.client !== "string" || typeof body.title !== "string" || typeof body.dueDays !== "number" || !Array.isArray(body.lines)) return jsonError(400, "Missing invoice details");
  const asset = body.asset === undefined || body.asset === "ckb" ? "ckb" : body.asset === "rusd" && pocketSettings.rusd ? "rusd" : null;
  if (!asset) return jsonError(400, "RUSD isn't available here");
  const lines: InvoiceLine[] = [];
  for (const l of body.lines as Array<Record<string, unknown>>) {
    let unitPrice: bigint;
    try { unitPrice = parseCkb(String(l?.unitPrice ?? "")); } catch { return jsonError(400, `Item prices are numbers of ${asset === "ckb" ? "CKB" : "RUSD"}, like 400 or 2.5`); }
    lines.push({ description: String(l?.description ?? "").trim(), quantity: Number(l?.quantity), unitPrice });
  }
  const draft = { client: body.client.trim(), title: body.title.trim(), note: typeof body.note === "string" ? body.note.trim() : "", dueDays: body.dueDays, lines };
  const check = validateInvoiceDraft(draft, asset === "ckb" ? "CKB" : "RUSD");
  if (!check.ok) return jsonError(400, check.reason);
  // Refused rather than cut: a shortened email or phone number reaches nobody (QA area C, finding 10).
  if (body.contact !== undefined && body.contact !== null && typeof body.contact !== "string") return jsonError(400, "The client contact is text: an email, a phone number or a handle");
  const contactText = typeof body.contact === "string" ? body.contact.trim() : "";
  if (contactText.length > INVOICE_CONTACT_MAX) return jsonError(400, `Keep the client contact to ${INVOICE_CONTACT_MAX} characters (this one has ${contactText.length})`);
  const contact = contactText || null;
  // Numbers run per creator; a unique index guards against two creates racing for the same one.
  for (let attempt = 0; attempt < 3; attempt++) {
    const [{ next } = { next: 1 }] = await db.select({ next: sql<number>`coalesce(max(${invoices.number}), 0) + 1` }).from(invoices).where(eq(invoices.issuerUserId, user.id));
    try {
      const [created] = await db.insert(invoices).values({
        issuerUserId: user.id, number: Number(next), slug: randomBytes(15).toString("base64url"), clientLabel: draft.client, clientContact: contact,
        title: draft.title, lines: lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice.toString() })),
        note: draft.note || null, total: invoiceTotal(lines), assetId: asset, dueAt: new Date(Date.now() + draft.dueDays * DAY_MS),
      }).returning({ id: invoices.id, slug: invoices.slug });
      return Response.json(created, { status: 201 });
    } catch (e) {
      if (!String(e).includes("invoices_issuer_number_key")) throw e;
    }
  }
  return jsonError(503, "Busy creating invoices; try again");
}

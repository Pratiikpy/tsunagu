import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { and, count, eq, gt, isNotNull, like, lt, sql } from "drizzle-orm";
import { emailAddresses, emailOutbox } from "@tsunagu/db";
import { emailTransport, normaliseEmail, sendEmail } from "@tsunagu/notify";
import { db, jsonError, log, requireUser } from "@/lib/server";

const CODE_TTL_MS = 10 * 60_000;
const MAX_ATTEMPTS = 5;
/** A new code at most once a minute, and five an hour. */
const RESEND_MS = 60_000;
const CODES_PER_HOUR = 5;
/** Codes one address may be sent in an hour, whichever accounts ask: nobody can flood a stranger's inbox. */
const CODES_PER_ADDRESS_PER_HOUR = 3;
const CODE_SUBJECT = "Your Tsunagu code";

const codeHash = (userId: string, code: string) => createHmac("sha256", process.env.TOKEN_KEY ?? "tsunagu-email").update(`${userId}:${code}`).digest("hex");

/** Whether email is on here, and this person's address and whether it is verified (ADR-196). */
export async function GET() {
  const { user, error } = await requireUser();
  if (!user) return error;
  const available = emailTransport() !== null;
  const [row] = await db.select().from(emailAddresses).where(eq(emailAddresses.userId, user.id));
  return Response.json({ available, email: row?.email ?? null, verified: Boolean(row?.verifiedAt) });
}

/** Add or change the address: a six-digit code is sent to it, and nothing is emailed until it is entered. */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const transport = emailTransport();
  if (!transport) return jsonError(404, "Email isn't set up on this Tsunagu");
  const body = (await request.json().catch(() => null)) as { email?: unknown } | null;
  const email = normaliseEmail(body?.email);
  if (!email) return jsonError(400, "That doesn't look like an email address");
  const [row] = await db.select().from(emailAddresses).where(eq(emailAddresses.userId, user.id));
  const now = Date.now();
  if (row?.lastCodeAt && now - row.lastCodeAt.getTime() < RESEND_MS) return jsonError(429, "A code was just sent. Wait a minute before asking for another.");
  const sentThisHour = row?.lastCodeAt && now - row.lastCodeAt.getTime() < 3_600_000 ? row.codesSent : 0;
  if (sentThisHour >= CODES_PER_HOUR) return jsonError(429, "Too many codes this hour. Try again later.");
  const [toThem] = await db.select({ n: count() }).from(emailOutbox)
    .where(and(eq(emailOutbox.toAddress, email), like(emailOutbox.subject, `${CODE_SUBJECT}%`), gt(emailOutbox.createdAt, new Date(now - 3_600_000))));
  if ((toThem?.n ?? 0) >= CODES_PER_ADDRESS_PER_HOUR) return jsonError(429, "That address was sent several codes this hour. Try again later.");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const values = { email, verifiedAt: null, codeHash: codeHash(user.id, code), codeExpiresAt: new Date(now + CODE_TTL_MS), attempts: 0, codesSent: sentThisHour + 1, lastCodeAt: new Date(now) };
  await db.insert(emailAddresses).values({ userId: user.id, ...values }).onConflictDoUpdate({ target: emailAddresses.userId, set: values });
  const ok = await sendEmail(db, transport, { userId: user.id, to: email, subject: `${CODE_SUBJECT}: ${code}`, secret: code,
    text: `Your code is ${code}.\n\nEnter it in Tsunagu within 10 minutes to get receipts and updates about your money at this address.\n\nIf you didn't ask for this, ignore this email: nothing is sent to you without the code.` },
  (e) => log.error("email_code_failed", { error: String(e) }));
  if (!ok) return jsonError(502, "The code couldn't be sent. Check the address and try again.");
  return Response.json({ sent: true, email });
}

/** Enter the code. Five wrong tries end it; ask for a new one. */
export async function PUT(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!/^\d{6}$/.test(code)) return jsonError(400, "The code is six digits");
  // Each try is counted before the code is compared, in one statement that refuses past the limit,
  // so tries sent at the same moment can't each read the old count (audit 06 follow-up, N6).
  const [row] = await db.update(emailAddresses).set({ attempts: sql`${emailAddresses.attempts} + 1` })
    .where(and(eq(emailAddresses.userId, user.id), isNotNull(emailAddresses.codeHash), gt(emailAddresses.codeExpiresAt, new Date()), lt(emailAddresses.attempts, MAX_ATTEMPTS)))
    .returning();
  if (!row?.codeHash) {
    const [any] = await db.select({ codeHash: emailAddresses.codeHash }).from(emailAddresses).where(eq(emailAddresses.userId, user.id));
    return jsonError(409, any?.codeHash ? "That code has expired. Ask for a new one." : "Ask for a code first");
  }
  const want = Buffer.from(row.codeHash, "hex");
  const got = Buffer.from(codeHash(user.id, code), "hex");
  if (!timingSafeEqual(want, got)) {
    return jsonError(400, row.attempts >= MAX_ATTEMPTS ? "Too many wrong codes. Ask for a new one." : "That code isn't right");
  }
  await db.update(emailAddresses).set({ verifiedAt: new Date(), codeHash: null, codeExpiresAt: null, attempts: 0 }).where(eq(emailAddresses.userId, user.id));
  return Response.json({ verified: true, email: row.email });
}

/** Remove the address: nothing more is emailed. */
export async function DELETE() {
  const { user, error } = await requireUser();
  if (!user) return error;
  await db.delete(emailAddresses).where(eq(emailAddresses.userId, user.id));
  return Response.json({ removed: true });
}

export const dynamic = "force-dynamic";

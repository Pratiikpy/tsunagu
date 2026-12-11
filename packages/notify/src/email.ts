import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";
import { randomBytes } from "node:crypto";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { emailAddresses, emailOutbox, type schema } from "@tsunagu/db";

type Db = NodePgDatabase<typeof schema>;

/**
 * Optional email (ADR-196). Off unless the operator sets it up:
 * - SMTP_URL=smtp://user:pass@host:587 (STARTTLS) or smtps://user:pass@host:465 (TLS from the start)
 *   and EMAIL_FROM="Tsunagu <hello@example.com>" send real mail;
 * - EMAIL_TRANSPORT=dev writes every message to the email_outbox table only, for development and
 *   the end-to-end suite, which reads it there. It is ignored on an https RP_ORIGIN (a public server).
 * Every message, sent or not, is recorded in email_outbox with what happened.
 */
export interface EmailConfig { kind: "smtp"; url: URL; from: string }
export type EmailTransport = EmailConfig | { kind: "dev"; from: string } | null;

export function emailTransport(env: NodeJS.ProcessEnv = process.env): EmailTransport {
  const from = env.EMAIL_FROM?.trim() || "Tsunagu <no-reply@tsunagu.invalid>";
  // The dev outbox keeps every message, codes included, readable in the database: never on a public
  // (https) deployment, where it would make anyone's address "verified" by whoever reads the table.
  if (env.EMAIL_TRANSPORT === "dev" && !env.RP_ORIGIN?.trim().toLowerCase().startsWith("https://")) return { kind: "dev", from };
  const raw = env.SMTP_URL?.trim();
  if (!raw || !env.EMAIL_FROM?.trim()) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "smtp:" && url.protocol !== "smtps:") return null;
    return { kind: "smtp", url, from };
  } catch { return null; }
}

/** A plain-text message, encoded for SMTP: headers, a blank line, the body with dot-stuffing and CRLF. */
export function formatMessage(m: { from: string; to: string; subject: string; text: string; date?: Date; messageId?: string }): string {
  const enc = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
  const domain = /@([^>\s]+)/.exec(m.from)?.[1] ?? "tsunagu.invalid";
  const headers = [
    `From: ${m.from}`, `To: ${m.to}`, `Subject: ${enc(m.subject.replace(/[\r\n]+/g, " "))}`, `Date: ${(m.date ?? new Date()).toUTCString()}`,
    `Message-ID: <${m.messageId ?? randomBytes(12).toString("hex")}@${domain}>`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64",
  ];
  const body = Buffer.from(m.text.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/.{1,76}/g, "$&\r\n");
  return `${headers.join("\r\n")}\r\n\r\n${body}`;
}

/** Reads SMTP replies line by line; a reply ends on a line whose 4th character is a space. */
class Replies {
  private buf = "";
  private waiting: Array<(r: { code: number; text: string }) => void> = [];
  private lines: string[] = [];
  constructor(private sock: Socket | TLSSocket) { this.attach(sock); }
  attach(sock: Socket | TLSSocket) {
    this.sock = sock;
    sock.setEncoding("utf8");
    sock.on("data", (d: string) => {
      this.buf += d;
      let i: number;
      while ((i = this.buf.indexOf("\r\n")) >= 0) {
        const line = this.buf.slice(0, i); this.buf = this.buf.slice(i + 2);
        this.lines.push(line);
        if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
          const text = this.lines.join("\n"); this.lines = [];
          this.waiting.shift()?.({ code: Number(line.slice(0, 3)), text });
        }
      }
    });
  }
  next(): Promise<{ code: number; text: string }> { return new Promise((res) => this.waiting.push(res)); }
  async cmd(line: string | null, want: number[]): Promise<string> {
    const p = this.next();
    if (line !== null) this.sock.write(`${line}\r\n`);
    const r = await p;
    if (!want.includes(r.code)) throw new Error(`SMTP ${r.code} after ${line?.split(" ")[0] ?? "greeting"}`);
    return r.text;
  }
}

/** Send one message over SMTP (RFC 5321), with STARTTLS or implicit TLS and AUTH PLAIN. */
export async function smtpSend(cfg: EmailConfig, to: string, message: string, timeoutMs = 20_000): Promise<void> {
  const host = cfg.url.hostname;
  const secure = cfg.url.protocol === "smtps:";
  const port = Number(cfg.url.port || (secure ? 465 : 587));
  const allowPlain = cfg.url.searchParams.get("tls") === "off"; // only for a local relay on the same machine
  let sock: Socket | TLSSocket = secure ? tlsConnect({ host, port, servername: host }) : netConnect({ host, port });
  sock.setTimeout(timeoutMs, () => sock.destroy(new Error("SMTP timed out")));
  const failed = new Promise<never>((_, rej) => sock.once("error", rej));
  const run = async () => {
    const r = new Replies(sock);
    await r.cmd(null, [220]);
    const ehlo = await r.cmd("EHLO tsunagu", [250]);
    if (!secure && !allowPlain) {
      if (!/STARTTLS/i.test(ehlo)) throw new Error("SMTP server offers no STARTTLS");
      await r.cmd("STARTTLS", [220]);
      sock.removeAllListeners("data");
      sock = tlsConnect({ socket: sock, servername: host });
      sock.once("error", () => undefined);
      r.attach(sock);
      // RFC 3207: after STARTTLS the client greets again; what it learned before is discarded.
      await r.cmd("EHLO tsunagu", [250]);
    }
    const user = decodeURIComponent(cfg.url.username);
    if (user) {
      const pass = decodeURIComponent(cfg.url.password);
      await r.cmd(`AUTH PLAIN ${Buffer.from(`\0${user}\0${pass}`, "utf8").toString("base64")}`, [235]);
    }
    const fromAddr = /<([^>]+)>/.exec(cfg.from)?.[1] ?? cfg.from;
    await r.cmd(`MAIL FROM:<${fromAddr}>`, [250]);
    await r.cmd(`RCPT TO:<${to}>`, [250, 251]);
    await r.cmd("DATA", [354]);
    const stuffed = message.replace(/\r\n\./g, "\r\n..");
    await r.cmd(`${stuffed}\r\n.`, [250]);
    await r.cmd("QUIT", [221]).catch(() => undefined);
    sock.end();
  };
  await Promise.race([run(), failed]);
}

const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
/** An address as typed, tidied, or null when it can't be one. */
export function normaliseEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const e = raw.trim();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

/**
 * Send (or, with the dev transport, only record) one email, always leaving a row in the outbox.
 * Never throws: a failure is recorded and reported back as false.
 */
export async function sendEmail(db: Db, t: EmailTransport, m: { userId: string | null; to: string; subject: string; text: string; secret?: string }, onError?: (e: unknown) => void): Promise<boolean> {
  if (!t) return false;
  // A one-time code is mailed but not kept: the outbox row of a real send says it was withheld, so the
  // table can't be read to verify an address (follow-up N6). The dev outbox keeps it: that is its job.
  const keep = (x: string) => (m.secret && t.kind === "smtp" ? x.split(m.secret).join("[code withheld]") : x);
  const [row] = await db.insert(emailOutbox).values({ userId: m.userId, toAddress: m.to, subject: keep(m.subject), text: keep(m.text), transport: t.kind }).returning({ id: emailOutbox.id });
  if (!row) return false;
  if (t.kind === "dev") { await db.update(emailOutbox).set({ sentAt: new Date() }).where(eq(emailOutbox.id, row.id)); return true; }
  try {
    await smtpSend(t, m.to, formatMessage({ from: t.from, to: m.to, subject: m.subject, text: m.text }));
    await db.update(emailOutbox).set({ sentAt: new Date() }).where(eq(emailOutbox.id, row.id));
    return true;
  } catch (e) {
    onError?.(e);
    await db.update(emailOutbox).set({ error: String((e as Error).message ?? e).slice(0, 200) }).where(eq(emailOutbox.id, row.id));
    return false;
  }
}

/** Kinds worth an email as well as a push: money waiting, money moved, a parcel on its way (ADR-196). */
export const EMAIL_KINDS = new Set(["payment.waiting", "payment.expiring", "sale.new", "order.charged", "order.returned", "request.declined", "request.delivered",
  "shop.sent", "order.shipped", "membership.ended", "membership.renew", "refund.arrived", "order.filled"]);

/** The verified address of each person who has one. */
export async function verifiedEmails(db: Db, userIds: string[]): Promise<Map<string, string>> {
  if (!userIds.length) return new Map();
  const rows = await db.select({ userId: emailAddresses.userId, email: emailAddresses.email }).from(emailAddresses)
    .where(and(inArray(emailAddresses.userId, userIds), isNotNull(emailAddresses.verifiedAt)));
  return new Map(rows.map((r) => [r.userId, r.email]));
}

/** The email for one notification: its title as the subject, its words, and the link to open. */
export function notificationEmail(origin: string, message: { title: string; body: string; url: string }): { subject: string; text: string } {
  const link = message.url.startsWith("/") ? `${origin}${message.url}` : origin;
  return {
    subject: message.title,
    text: `${message.title}\n\n${message.body}\n\nOpen it in Tsunagu: ${link}\n\nYou get these because you added this address in Tsunagu. Remove it there any time: ${origin}/activity`,
  };
}

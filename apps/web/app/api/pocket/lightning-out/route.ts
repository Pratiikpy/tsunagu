import { and, count, desc, eq, gt, inArray, or } from "drizzle-orm";
import { cchFee, cchNumber, formatAmount, grossForNet } from "@tsunagu/core";
import { lightningPayouts } from "@tsunagu/db";
import { CchError, cchSettings, getCchOrder, sendBtc } from "@/lib/cch";
import { db, jsonError, log, pocketSettings, requireUser } from "@/lib/server";

/** A Lightning invoice (BOLT11) for the network this hub's CCH serves: mainnet, testnet, signet or regtest. */
const BOLT11 = /^ln(bc|tb|tbs|bcrt)[0-9]*[munp]?1[02-9ac-hj-np-z]{50,}$/;
/** The smallest routing budget a take-out carries, in sats (QA: a 52-sat take-out had a budget of 0 and failed). */
const MIN_TAKE_OUT_ROUTING_SATS = 3n;
const maxOf = (a: bigint, b: bigint) => (a > b ? a : b);
/** Take-outs to Lightning one person may have under way at once: ones her pocket has actually paid into. */
const MAX_PENDING_PAYOUTS = 3;
/** Quotes (checked, maybe never sent) one person may ask for in a window. */
const MAX_QUOTES_PER_WINDOW = 10;
const QUOTE_WINDOW_MS = 10 * 60_000;
/** The bridge's states for an order whose wBTC has reached it: her pocket paid, and the payout is still moving. */
const UNDER_WAY = ["IncomingAccepted", "OutgoingInFlight"];
/** How long a take-out quote can still be paid into: a quote older than this never starts. */
const QUOTE_LIFETIME_MS = 24 * 60 * 60_000;
/** The most rows read from the bridge per check: those under way plus the newest quotes. */
const MAX_PAYOUTS_READ = 20;

/**
 * Take-outs really under way: the bridge holds her wBTC and hasn't finished. A quote she only
 * checked stays "Pending" at the bridge and is not counted (QA area I F4). Rows that looked under way
 * are read fresh from the bridge first, since nothing else updates a take-out nobody is watching.
 */
async function payoutsUnderWay(userId: string): Promise<number> {
  // Bounded (audit 05, P2-10): rows under way, and quotes young enough that her pocket could still
  // pay them; a quote older than a day can no longer start, so it is never read again.
  const rows = await db.select({ id: lightningPayouts.id, hash: lightningPayouts.paymentHash, status: lightningPayouts.cchStatus }).from(lightningPayouts)
    .where(and(eq(lightningPayouts.userId, userId), or(inArray(lightningPayouts.cchStatus, UNDER_WAY),
      and(eq(lightningPayouts.cchStatus, "Pending"), gt(lightningPayouts.createdAt, new Date(Date.now() - QUOTE_LIFETIME_MS))))))
    .orderBy(desc(lightningPayouts.createdAt)).limit(MAX_PAYOUTS_READ);
  let n = 0;
  for (const row of rows) {
    const order = await getCchOrder(row.hash).catch(() => null);
    const status = order?.status ?? row.status;
    if (status !== row.status) await db.update(lightningPayouts).set({ cchStatus: status, updatedAt: new Date() }).where(eq(lightningPayouts.id, row.id));
    if (UNDER_WAY.includes(status)) n += 1;
  }
  return n;
}

/**
 * Take wBTC out to a Lightning wallet (PLAN 10.1, step 4): the creator pastes an invoice from her own
 * Lightning wallet, the CCH answers with a Fiber invoice in wBTC on the same payment hash, and her
 * pocket pays it from its wBTC channel. The CCH pays her Lightning invoice once her wBTC arrives; if
 * it can't, her wBTC comes back (spike, case J). This only quotes and records: the paying is signed
 * on her device.
 */
export async function POST(request: Request) {
  const { user, error } = await requireUser();
  if (!user) return error;
  const settings = (() => { try { return cchSettings(); } catch { return null; } })();
  if (!settings || !pocketSettings.wbtc) return jsonError(409, "Taking Bitcoin out to Lightning isn't available here yet.");
  const body = (await request.json().catch(() => null)) as { invoice?: unknown } | null;
  const invoice = typeof body?.invoice === "string" ? body.invoice.trim().toLowerCase().replace(/^lightning:/, "") : "";
  if (!BOLT11.test(invoice) || invoice.length > 2000) return jsonError(400, "Paste a Lightning invoice from your wallet: it starts with \"ln\". Nothing was taken.");
  if ((await payoutsUnderWay(user.id)) >= MAX_PENDING_PAYOUTS) return jsonError(429, `You have ${MAX_PENDING_PAYOUTS} take-outs to Lightning under way already. Let them finish first. Nothing was taken.`);
  // Quotes she checked but never sent cost nothing, but each is an order at the bridge: a few a minute is plenty.
  const [recent] = await db.select({ n: count() }).from(lightningPayouts)
    .where(and(eq(lightningPayouts.userId, user.id), gt(lightningPayouts.createdAt, new Date(Date.now() - QUOTE_WINDOW_MS))));
  if ((recent?.n ?? 0) >= MAX_QUOTES_PER_WINDOW) return jsonError(429, "That's a lot of take-out checks in a few minutes. Wait a moment, then try again. Nothing was taken.");
  let order;
  try {
    order = await sendBtc(invoice, pocketSettings.invoiceCurrency);
  } catch (e) {
    if (e instanceof CchError) {
      log.error("lightning_out_cch_error", { kind: e.kind, error: e.message });
      const message = /amount/i.test(e.message) && /missing|zero/i.test(e.message) ? "This invoice has no amount. Make one for the amount you want to take out, then paste it here."
        : /expir/i.test(e.message) ? "This invoice has expired. Make a new one in your wallet, then paste it here."
        : /network|currency/i.test(e.message) ? "This invoice is for another Bitcoin network than this one."
        : e.kind === "unreachable" ? "The Lightning bridge didn't answer. Nothing was taken; please try again in a minute."
        : "The Lightning bridge can't pay this invoice. Nothing was taken.";
      return jsonError(e.kind === "unreachable" ? 502 : 400, message);
    }
    throw e;
  }
  const fiberInvoice = order.incoming_invoice?.Fiber;
  let total: bigint;
  let fee: bigint;
  try { total = cchNumber(order.amount_sats); fee = cchNumber(order.fee_sats); } catch { return jsonError(502, "The Lightning bridge answered with something unreadable. Nothing was taken."); }
  const receive = total - fee;
  const maxFee = cchFee(receive, settings.maxBaseFeeSats, settings.maxFeeRatePerMillion);
  if (!fiberInvoice || fee > maxFee || receive <= 0n) {
    log.error("lightning_out_order_refused", { fee: fee.toString(), maxFee: maxFee.toString(), hasInvoice: Boolean(fiberInvoice) });
    return jsonError(502, "The Lightning bridge offered terms Tsunagu doesn't accept. Nothing was taken.");
  }
  // Her pocket pays the bridge's invoice plus the hub's routing fee: at most Tsunagu's rate, as for every
  // payment, but never under a few sats, or a small take-out has no routing budget at all.
  const pay = maxOf(grossForNet(total, pocketSettings.platformFeeBasisPoints), total + MIN_TAKE_OUT_ROUTING_SATS);
  await db.insert(lightningPayouts).values({ userId: user.id, paymentHash: order.payment_hash, destination: invoice, fiberInvoice, amountSats: receive, feeSats: fee, cchStatus: order.status })
    .onConflictDoNothing();
  return Response.json({
    paymentHash: order.payment_hash, fiberInvoice, receiveSats: receive.toString(), bridgeFeeSats: fee.toString(), payFromPocket: pay.toString(),
    routingFeeAtMost: (pay - total).toString(), summary: `${formatAmount(receive, "wbtc")} to your Lightning wallet`,
  });
}

export const dynamic = "force-dynamic";

import { and, count, eq, inArray } from "drizzle-orm";
import { cchFee, cchNumber, formatAmount, grossForNet } from "@tsunagu/core";
import { lightningPayouts } from "@tsunagu/db";
import { CchError, cchSettings, sendBtc } from "@/lib/cch";
import { db, jsonError, log, pocketSettings, requireUser } from "@/lib/server";

/** A Lightning invoice (BOLT11) for the network this hub's CCH serves: mainnet, testnet, signet or regtest. */
const BOLT11 = /^ln(bc|tb|tbs|bcrt)[0-9]*[munp]?1[02-9ac-hj-np-z]{50,}$/;
/** Take-outs to Lightning one person may have under way at once. */
const MAX_PENDING_PAYOUTS = 3;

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
  const [pending] = await db.select({ n: count() }).from(lightningPayouts)
    .where(and(eq(lightningPayouts.userId, user.id), inArray(lightningPayouts.cchStatus, ["Pending", "IncomingAccepted", "OutgoingInFlight"])));
  if ((pending?.n ?? 0) >= MAX_PENDING_PAYOUTS) return jsonError(429, `You have ${MAX_PENDING_PAYOUTS} take-outs to Lightning under way already. Let them finish first.`);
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
  // Her pocket pays the bridge's invoice plus the hub's routing fee (at most Tsunagu's rate, as for every payment).
  const pay = grossForNet(total, pocketSettings.platformFeeBasisPoints);
  await db.insert(lightningPayouts).values({ userId: user.id, paymentHash: order.payment_hash, destination: invoice, fiberInvoice, amountSats: receive, feeSats: fee, cchStatus: order.status })
    .onConflictDoNothing();
  return Response.json({
    paymentHash: order.payment_hash, fiberInvoice, receiveSats: receive.toString(), bridgeFeeSats: fee.toString(), payFromPocket: pay.toString(),
    routingFeeAtMost: (pay - total).toString(), summary: `${formatAmount(receive, "wbtc")} to your Lightning wallet`,
  });
}

export const dynamic = "force-dynamic";

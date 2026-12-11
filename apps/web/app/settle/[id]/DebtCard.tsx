"use client";

import { formatBalance, formatCkb, grossForNet, netThatFits, parseCkb, roundUpToCent, settleAmountRefusal } from "@tsunagu/core";
import Link from "next/link";
import { useState } from "react";
import { abandonRequest, getPocket, payRequest, spendable, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { LocalPrice } from "../../_ui/LocalPrice";
import { friendlyError, PersonError } from "@/lib/person-error";
import { isNoPocket, NoPocketError } from "@/lib/no-pocket";
import { SetUpPocket } from "../../_ui/SetUpPocket";

/** The pocket holds less than the payment: what it has, so the card can say what is missing. */
class NotEnough extends Error {
  constructor(public readonly have: bigint) { super("not enough"); }
}

type Props = {
  ledgerId: string; to: string; toName: string; owed: bigint;
  /** What the receiver can take in one payment now, or null when unknown (checked again on Pay). */
  fits: bigint | null;
  /** A payment of mine in this tab is still on its way: one at a time. */
  myPaying: boolean;
  settings: PocketSettings; rpId: string;
  /** The payment landed: what reached the friend, for the tab's finish. */
  onPaid: (amount: bigint) => void;
};

/** A hundredth of a CKB, in shannons. */
const CENT = 1_000_000n;

/** The amount as it reads in a field: "379.25", no thousands separators. */
const plain = (v: bigint) => formatCkb(v).replace(/,/g, "");

/**
 * One debt of mine (F_SettleUp), paid all at once or in parts. A debt bigger than the receiver's
 * pocket can take in one payment offers the part that fits and says the rest stays owed (QA area E,
 * finding 1); a pocket without enough is told what is missing before anything is asked of the hub
 * (finding 2).
 */
export function DebtCard({ ledgerId, to, toName, owed, fits: fitsAtLoad, myPaying, settings, rpId, onPaid }: Props) {
  const [fits, setFits] = useState<bigint | null>(fitsAtLoad);
  const firstPart = fits !== null && fits < owed ? fits : owed;
  const [text, setText] = useState(firstPart > 0n ? plain(firstPart) : "");
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [short, setShort] = useState<{ have: bigint; gross: bigint } | null>(null);
  const bp = settings.platformFeeBasisPoints;
  const amount = ((): bigint | null => { try { return parseCkb(text); } catch { return null; } })();
  const refusal = amount === null ? "The amount is a number of CKB, like 12 or 2.5" : settleAmountRefusal(owed, amount);
  const overRoom = amount !== null && fits !== null && amount > fits;
  const gross = amount !== null && amount > 0n ? grossForNet(amount, bp) : null;
  const partial = amount !== null && amount < owed;

  async function pay() {
    if (amount === null || refusal || !gross) return;
    setError(null); setShort(null);
    try {
      setStep("Unlocking your pocket: approve with your face, fingerprint or screen lock…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new NoPocketError();
      // Checked before the payment is asked for: "not enough" never reaches the hub or the tab.
      const have = await spendable(pocket, "ckb");
      if (have < gross) throw new NotEnough(have);
      setStep(`Paying ${toName} ${formatCkb(amount)} CKB…`);
      const r = await fetch(`/api/ledgers/${ledgerId}/settle`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: JSON.stringify({ to, amount: amount.toString() }) });
      const j = (await r.json().catch(() => ({}))) as { id?: string; invoice?: string; paymentHash?: string; price?: string; error?: string; fits?: string };
      if (r.status === 409 && j.fits !== undefined) {
        // The receiver's pocket can't take this much at once: offer exactly what fits now.
        const now = BigInt(j.fits);
        setFits(now);
        if (now > 0n) setText(plain(now < owed ? now : owed));
      }
      if (!r.ok || !j.id || !j.invoice || !j.paymentHash || !j.price) throw new PersonError(j.error ?? "The payment couldn't start. Nothing was charged.");
      const status = await payRequest(pocket, { id: j.id, invoice: j.invoice, paymentHash: j.paymentHash, price: j.price });
      if (status === "Failed") {
        // Give it up at once, so it never reads as a payment and Pay is free again.
        abandonRequest(j.id);
        throw new PersonError("The payment didn't go through. Nothing was taken; try again.");
      }
      setStep(null);
      onPaid(amount);
    } catch (e) {
      setStep(null);
      if (e instanceof NotEnough) { setShort({ have: e.have, gross }); return; }
      setError(friendlyError(e, "The payment didn't start. Nothing was taken; try again."));
    }
  }

  // What the pocket can pay instead, rounded down to a hundredth of a CKB so the offer reads plainly.
  const exactFit = short ? netThatFits(short.have, bp) : 0n;
  const canFit = exactFit - (exactFit % CENT);
  return (
    <div className="card" style={{ gap: 8 }} data-testid="my-debt">
      <div className="kv"><strong>You owe {toName}</strong><strong>{formatCkb(owed)} CKB<LocalPrice shannons={owed} /></strong></div>
      {fits !== null && fits < owed && (
        <p className="hint" style={{ margin: 0 }} data-testid="settle-fits">
          {fits > 0n
            ? <>{toName}&apos;s pocket can take at most {formatCkb(fits)} CKB in one payment right now. Pay that part now; the rest stays on the tab, and you pay it next.</>
            : <>{toName}&apos;s pocket can&apos;t take any more money right now. You can pay once they have spent or taken some out.</>}
        </p>
      )}
      {fits !== 0n && <label className="form-field"><span>Pay now (CKB)</span>
        <input inputMode="decimal" value={text} onChange={(e) => { setText(e.target.value); setShort(null); }} data-testid="settle-amount" /></label>}
      {amount !== null && !refusal && gross && (
        // What leaves the pocket is exactly `gross`: the part plus Tsunagu's 1% fee, which the payer covers.
        <span className="sub" data-testid="settle-breakdown">{toName} gets the full {formatCkb(amount)} CKB. You pay {formatCkb(gross)} CKB: that plus Tsunagu&apos;s 1% fee ({formatCkb(gross - amount)} CKB).{partial ? ` ${formatCkb(owed - amount)} CKB stays owed.` : ""} This really sends the money.</span>
      )}
      {text !== "" && refusal && <span className="sub" role="status">{refusal}.</span>}
      {overRoom && fits !== null && fits > 0n && <span className="sub" role="status">That&apos;s more than {toName} can take in one payment now ({formatCkb(fits)} CKB).</span>}
      {short && (
        <div className="alert" role="alert" data-testid="settle-not-enough">
          <strong>You need {formatBalance(roundUpToCent(short.gross - short.have), "ckb")} more</strong>
          <span style={{ display: "block" }}>Your pocket has {formatBalance(short.have, "ckb")} ready to spend. Nothing was sent.</span>
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
            <Link href="/pocket/add" className="btn small">Add money to my pocket</Link>
            {canFit > 0n && <button type="button" className="btn second small" onClick={() => { setText(plain(canFit < owed ? canFit : owed)); setShort(null); }}>Pay {formatCkb(canFit < owed ? canFit : owed)} CKB now instead</button>}
          </span>
        </div>
      )}
      {myPaying && <span className="sub" data-testid="settle-wait">Your last payment in this tab is on its way. Pay is back once it lands; if it never left your pocket, it is cancelled within a minute.</span>}
      {step && <p className="hint" role="status" aria-live="polite" style={{ margin: 0 }}>{step}</p>}
      {error && (isNoPocket(error) ? <SetUpPocket back={`/settle/${ledgerId}`} label="Set up my pocket" /> : <div className="alert" role="alert">{error}</div>)}
      <button type="button" className="btn" disabled={Boolean(step) || myPaying || Boolean(refusal) || overRoom || fits === 0n || !gross} onClick={pay}>
        {gross && amount !== null ? `Pay ${toName} ${formatCkb(amount)} CKB + 1% fee` : fits === 0n ? `Pay ${toName} later` : `Pay ${toName}`}
      </button>
    </div>
  );
}

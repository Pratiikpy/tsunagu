"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PaidKnot } from "../_ui/PaidKnot";

const KEY = "tsunagu-first-payment-seen";

/**
 * The first money a creator ever earns, marked once on Home with the tied red thread fans see when
 * they pay (creator audit P2-22: it arrived as a plain "Landed" stamp). Shown until she closes it,
 * for a week at most; remembered per page in this browser only.
 */
export function FirstPayment({ handle, amount, what }: { handle: string; amount: string; what: string }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    try { setShown(localStorage.getItem(KEY) !== handle); } catch { setShown(true); }
  }, [handle]);
  if (!shown) return null;
  function close() {
    try { localStorage.setItem(KEY, handle); } catch { /* not remembered: it shows again next time */ }
    setShown(false);
  }
  return (
    <section className="card first-payment" aria-labelledby="first-payment-title" data-testid="first-payment">
      <PaidKnot label="Paid" />
      <h2 id="first-payment-title" className="display">Your first payment!</h2>
      <p className="sub" style={{ margin: 0 }}>{what}: {amount} reached your pocket. Every payment from here lands the same way, straight to you.</p>
      <div className="first-payment-actions">
        <Link href="/money" className="btn second plain small">See it in Money</Link>
        <button type="button" className="btn second plain small" onClick={close}>Close</button>
      </div>
    </section>
  );
}

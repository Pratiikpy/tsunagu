"use client";

import { useState } from "react";
import { checkFillProof, paidInProof } from "@/lib/fill-proof-client";
import { Svg } from "../../_ui/Svg";
import { friendlyError } from "@/lib/person-error";

const CHECK = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>';

type Props =
  /** A group order or goal share: its order's fill proof, which anyone can check in their browser. */
  | { kind: "order"; campaignId: string; paymentHash: string }
  /** Any other payment: Fiber keeps no public record of it, so only the receipt itself is shared. */
  | { kind: "record" };

/**
 * The receipt's "anyone can check this is real" row (design board V3Receipt), claiming only what a
 * reader can check. An order's receipt checks the oracle's fill signature and finds this payment
 * among the paid ones; any other receipt says plainly where it comes from.
 */
export function ReceiptCheck(props: Props) {
  const [state, setState] = useState<"idle" | "checking" | "ok" | "failed" | "error">("idle");
  const [detail, setDetail] = useState<string | null>(null);

  async function handleCheck() {
    if (props.kind !== "order") return;
    setState("checking"); setDetail(null);
    try {
      const r = await checkFillProof(props.campaignId);
      const mine = paidInProof(r.proof, props.paymentHash);
      const ok = r.committed && r.signed && r.reached && mine;
      setState(ok ? "ok" : "failed");
      setDetail(ok
        ? `Checked in your browser: the oracle's signature that the order filled is valid, and this payment (${props.paymentHash.slice(0, 12)}…) is one of the ${r.paid} paid.`
        : !mine ? "The order's proof doesn't list this payment as paid." : "The order's fill proof did not check out.");
    } catch (e) {
      setState("error");
      setDetail(friendlyError(e, "The proof couldn't be checked"));
    }
  }

  return (
    <div className="ticket-check" data-testid="receipt-check" data-state={state}>
      <span className="ticket-check-icon"><Svg svg={CHECK} /></span>
      <div>
        {props.kind === "order" ? (
          <>
            <p>Anyone can check this order filled: Tsunagu&apos;s oracle signed it, and this payment is one of the held ones.</p>
            {state === "idle" || state === "checking"
              ? <button type="button" className="ticket-check-btn" disabled={state === "checking"} onClick={handleCheck}>{state === "checking" ? "Checking…" : "Check it now"}</button>
              : <p className={state === "ok" ? "ticket-check-ok" : "ticket-check-bad"} role="status">{detail}</p>}
          </>
        ) : (
          <p>Anyone with this link sees this same receipt. It is Tsunagu&apos;s record of the payment, written from the payment network&apos;s own record; payments like this aren&apos;t on a public ledger.</p>
        )}
      </div>
    </div>
  );
}

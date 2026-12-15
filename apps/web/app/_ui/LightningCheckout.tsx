"use client";

import { formatAmount } from "@tsunagu/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { qrSvg, useCopy } from "./ShareTools";
import { LocalPrice } from "./LocalPrice";
import { LocalTime } from "./LocalTime";

/** A Lightning checkout as the server describes it (lib/lightning.ts LightningView). */
export interface LightningView {
  id: string;
  state: "awaiting" | "on-its-way" | "waiting-for-creator" | "paid" | "refunded" | "expired";
  purpose: string;
  bolt11: string;
  paymentHash: string;
  totalSats: string;
  feeSats: string;
  creatorSats: string;
  price: string;
  expiresAt: string;
  returnsAt: string | null;
  payeeName: string;
  payeeHandle: string;
  creatorAway: boolean;
  receipt: string | null;
  unlock: { secret: string; wrap: string; assetId: string; mime: string; fileName: string } | null;
}

type Phase =
  | { kind: "starting" }
  | { kind: "live"; view: LightningView }
  | { kind: "error"; message: string };

const POLL_MS = 2500;

/** The open checkout for one order, kept for this tab so coming back to it doesn't make a new invoice. */
const KEPT = "tsunagu-ln-checkout:";
function keptCheckout(body: string): { id: string; key: string } | null {
  try {
    const v = sessionStorage.getItem(KEPT + body);
    const p = v ? (JSON.parse(v) as { id?: unknown; key?: unknown }) : null;
    return p && typeof p.id === "string" && typeof p.key === "string" ? { id: p.id, key: p.key } : null;
  } catch { return null; }
}
function keepCheckout(body: string, a: { id: string; key: string }): void {
  try { sessionStorage.setItem(KEPT + body, JSON.stringify(a)); } catch { /* private mode: a reload makes a new invoice */ }
}
function forgetCheckout(body: string): void {
  try { sessionStorage.removeItem(KEPT + body); } catch { /* nothing kept */ }
}
const sats = (s: string | bigint) => formatAmount(BigInt(s), "wbtc");

/** "12:04" or "1:02:09" until `iso`; "0:00" once passed. */
function left(iso: string, now: number): string {
  const s = Math.max(0, Math.floor((Date.parse(iso) - now) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

type Props = {
  /** What is being bought, as POST /api/lightning takes it (kind and its fields). */
  request: Record<string, unknown>;
  /** The creator's name, for the sentences. */
  name: string;
  /** What the fan sees as the thing: "a 5 CKB treat", "Sticker pack × 2". */
  what: string;
  /** Leave Lightning and go back to the other ways to pay. */
  onBack: () => void;
  /** Called once with the final paid view (an unlock opens its file from it). */
  onPaid?: (view: LightningView) => void;
  /** Extra content shown once paid (the unlocked file, a thank-you). */
  paidExtra?: React.ReactNode;
};

/**
 * Pay with Bitcoin Lightning (PLAN 10.1): no sign-up, no pocket. A Lightning invoice as a QR code and
 * as text, the sats with the bridge's fee shown plainly, the time left, and where the payment is now,
 * from "waiting for your payment" to a receipt. Every failure says plainly that nothing was taken.
 */
export function LightningCheckout({ request, name, what, onBack, onPaid, paidExtra }: Props) {
  const [phase, setPhase] = useState<Phase>({ kind: "starting" });
  const [now, setNow] = useState(() => Date.now());
  const [attempt, setAttempt] = useState(0);
  const auth = useRef<{ id: string; key: string } | null>(null);
  const reported = useRef(false);
  const { copied, copy } = useCopy();
  const body = useMemo(() => JSON.stringify(request), [request]);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    auth.current = null;
    reported.current = false;
    setPhase({ kind: "starting" });
    const poll = async () => {
      const a = auth.current;
      if (!a || !live) return;
      const r = await fetch(`/api/lightning/${a.id}`, { headers: { "x-lightning-key": a.key } }).catch(() => null);
      const view = r?.ok ? ((await r.json().catch(() => null)) as LightningView | null) : null;
      if (!live) return;
      if (view) {
        setPhase({ kind: "live", view });
        if (view.state === "paid" && !reported.current) { reported.current = true; onPaid?.(view); }
        if (view.state === "paid" || view.state === "refunded" || view.state === "expired") { forgetCheckout(body); return; }
      }
      timer = setTimeout(() => { void poll(); }, POLL_MS);
    };
    void (async () => {
      // A reload, Back, or "Other ways to pay" then Lightning again picks up the invoice already made
      // for this same order in this tab, instead of making another one (QA area I F3).
      const kept = attempt === 0 ? keptCheckout(body) : null;
      if (kept) {
        const r = await fetch(`/api/lightning/${kept.id}`, { headers: { "x-lightning-key": kept.key } }).catch(() => null);
        const view = r?.ok ? ((await r.json().catch(() => null)) as LightningView | null) : null;
        if (!live) return;
        if (view && view.state !== "refunded" && view.state !== "expired") {
          auth.current = kept;
          await poll();
          return;
        }
        forgetCheckout(body);
      }
      const r = await fetch("/api/lightning", { method: "POST", headers: { "content-type": "application/json" }, body }).catch(() => null);
      const j = (await r?.json().catch(() => null)) as { id?: string; key?: string; error?: string } | null;
      if (!live) return;
      if (!r?.ok || !j?.id || !j.key) {
        setPhase({ kind: "error", message: j?.error ?? "Tsunagu couldn't be reached. Nothing was created or taken; please try again." });
        return;
      }
      auth.current = { id: j.id, key: j.key };
      keepCheckout(body, auth.current);
      await poll();
    })();
    return () => { live = false; if (timer) clearTimeout(timer); };
    // A new attempt (Try again) starts a fresh checkout.
  }, [body, attempt]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const view = phase.kind === "live" ? phase.view : null;
  const svg = useMemo(() => (view ? qrSvg(`lightning:${view.bolt11.toUpperCase()}`) : ""), [view?.bolt11]);
  const again = () => setAttempt((n) => n + 1);

  if (phase.kind === "starting") {
    return (
      <section className="card ln-card" aria-labelledby="ln-title" data-testid="ln-starting">
        <span className="label" id="ln-title">Pay with Lightning</span>
        <p className="lead" role="status" aria-live="polite" style={{ margin: 0 }}>Making a Lightning payment code for {what}…</p>
      </section>
    );
  }

  if (phase.kind === "error") {
    return (
      <section className="card ln-card" aria-labelledby="ln-title" data-testid="ln-error">
        <span className="label" id="ln-title">Pay with Lightning</span>
        <div className="alert" role="alert">{phase.message}</div>
        <button type="button" className="btn second" onClick={again}>Try again</button>
        <button type="button" className="btn second plain" onClick={onBack}>Other ways to pay</button>
      </section>
    );
  }

  const v = phase.view;
  const expiresIn = left(v.expiresAt, now);
  const timeUp = Date.parse(v.expiresAt) <= now;
  const breakdown = (
    <div className="breakdown" data-testid="ln-breakdown">
      <div><span>{name} gets</span><strong data-testid="ln-creator-sats">{sats(v.creatorSats)}</strong></div>
      <div><span>Lightning bridge fee</span><strong data-testid="ln-fee">{sats(v.feeSats)}</strong></div>
      <hr />
      <div><strong>You pay</strong><span className="display" style={{ fontSize: 15 }} data-testid="ln-total">{sats(v.totalSats)}<LocalPrice shannons={v.totalSats} asset="wbtc" /></span></div>
      <p className="sub" style={{ margin: 0 }}>Priced at {v.price}, at today&apos;s Bitcoin rate.</p>
    </div>
  );

  if (v.state === "paid") {
    return (
      <section className="card ln-card ln-done" aria-labelledby="ln-title" data-testid="ln-paid">
        <span className="pill ok" style={{ alignSelf: "flex-start" }}>Paid <span lang="ja">済</span></span>
        <h2 className="display" id="ln-title" style={{ margin: 0, fontSize: 22 }}>Paid with Lightning</h2>
        <p className="lead" style={{ margin: 0 }}>{sats(v.creatorSats)} reached {name}. Your wallet paid {sats(v.totalSats)}, the bridge fee included.</p>
        {paidExtra}
        <div className="kv"><span>Payment hash</span><button type="button" className="btn second plain small ln-hash" data-testid="ln-hash" title={v.paymentHash} onClick={() => copy("hash", v.paymentHash)}>{copied === "hash" ? "Copied" : `${v.paymentHash.slice(0, 10)}…${v.paymentHash.slice(-6)}`}</button></div>
        <p className="sub" style={{ margin: 0 }}>Your Lightning wallet keeps this payment&apos;s proof (its preimage), which matches this hash.</p>
        {v.receipt ? <a href={`/r/${v.receipt}`} className="btn" data-testid="ln-receipt">See the receipt</a> : <p className="hint">The receipt appears in a moment.</p>}
        <a href={`/${v.payeeHandle}`} className="btn second plain">Back to {name}&apos;s page</a>
      </section>
    );
  }

  if (v.state === "refunded" || v.state === "expired") {
    const refunded = v.state === "refunded";
    return (
      <section className="card ln-card" aria-labelledby="ln-title" data-testid={refunded ? "ln-refunded" : "ln-expired"}>
        <span className="pill no" style={{ alignSelf: "flex-start" }}>{refunded ? "Returned" : "Expired"}</span>
        <h2 className="display" id="ln-title" style={{ margin: 0, fontSize: 22 }}>{refunded ? "Your payment came back" : "This payment code expired"}</h2>
        <p className="lead" style={{ margin: 0 }}>
          {refunded
            ? `${name} couldn't take it in time, so your Lightning wallet got all ${sats(v.totalSats)} back. Nothing was taken.`
            : "Nobody paid it before it ran out. Nothing was taken. If your wallet tried to pay it, the payment was refused."}
        </p>
        <button type="button" className="btn" onClick={again}>Get a new payment code</button>
        <button type="button" className="btn second plain" onClick={onBack}>Other ways to pay</button>
      </section>
    );
  }

  if (v.state === "on-its-way" || v.state === "waiting-for-creator") {
    const waiting = v.state === "waiting-for-creator";
    return (
      <section className="card ln-card" aria-labelledby="ln-title" data-testid={waiting ? "ln-waiting" : "ln-on-its-way"}>
        <span className="pill wait" style={{ alignSelf: "flex-start" }}>{waiting ? "Waiting" : "On its way"} <span lang="ja">{waiting ? "待ち" : "送金中"}</span></span>
        <h2 className="display" id="ln-title" style={{ margin: 0, fontSize: 22 }}>{waiting ? `Waiting for ${name} to collect it` : `Passing it to ${name}…`}</h2>
        <p className="lead" style={{ margin: 0 }} role="status" aria-live="polite">
          {waiting
            ? `Your ${sats(v.totalSats)} is held safely. It completes the moment ${name} opens Tsunagu. If ${name} isn't back by `
            : `Your wallet paid. It's on its way to ${name}'s pocket; this takes a few seconds.`}
          {waiting && <strong><LocalTime iso={v.returnsAt ?? v.expiresAt} /></strong>}
          {waiting && ", your wallet gets it all back automatically. Nothing is lost."}
        </p>
        {breakdown}
        <p className="hint" style={{ margin: 0 }}>Keep this page open to see it land. Your wallet shows the payment as pending until then.</p>
      </section>
    );
  }

  return (
    <section className="card ln-card" aria-labelledby="ln-title" data-testid="ln-awaiting">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span className="label" id="ln-title">Pay with Lightning</span>
        <span className="pill wait ln-countdown" data-testid="ln-countdown" aria-label={`Pay within ${expiresIn}`}>{timeUp ? "Expired" : `Pay within ${expiresIn}`}</span>
      </div>
      <p className="sub" style={{ margin: 0 }}>Scan with any Bitcoin Lightning wallet. No sign-up, no Tsunagu pocket.</p>
      {/* Generated here from the invoice the server returned, never from user-supplied markup. */}
      <a href={`lightning:${v.bolt11}`} className="ln-qr" data-testid="ln-qr" aria-label={`Lightning payment code for ${sats(v.totalSats)}: open it in your wallet`} dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="ln-invoice-row">
        <code className="ln-invoice" data-testid="ln-invoice">{v.bolt11}</code>
        <button type="button" className="btn second plain small" data-testid="ln-copy" onClick={() => copy("invoice", v.bolt11)}>{copied === "invoice" ? "Copied" : "Copy payment code"}</button>
      </div>
      {breakdown}
      {v.creatorAway && (
        <p className="note-row wait ln-away" data-testid="ln-away" style={{ margin: 0 }}>
          {name}&apos;s pocket isn&apos;t open right now. If you pay, it completes when {name} is back. If that isn&apos;t by <strong><LocalTime iso={v.expiresAt} /></strong>, your wallet gets it all back automatically.
        </p>
      )}
      <p className="hint" role="status" aria-live="polite" style={{ margin: 0 }} data-testid="ln-status">{timeUp ? "Time's up: this payment code can't be paid any more. Nothing was taken." : "Waiting for your payment…"}</p>
      <button type="button" className="btn second plain" onClick={onBack}>Other ways to pay</button>
    </section>
  );
}

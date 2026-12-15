"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { ICONS as FAILED } from "../_boards/F_Failed";
import { Scene } from "./Scene";
import { Svg } from "./Svg";

const WALLET = FAILED[2];
const NO_SIGNAL = FAILED[3];
const RETRY_SMALL = FAILED[4];
const RETRY = FAILED[5];

type Props = {
  /** The creator's name, as the page shows it. */
  name: string;
  handle: string;
  /** What the person tried to pay, already formatted ("12 CKB"). */
  amount: string;
  /** What the pocket holds now, read from it after the failure; left out when it wasn't read. */
  pocketNow?: string | null;
  /** The retry button's words, for example "Try again: hold 12 CKB". */
  retryLabel: string;
  onRetry: () => void;
  /** While a retry runs on this screen: what it is doing (the button waits meanwhile). */
  progress?: string | null;
  /** Why a retry on this screen did not start (for example, not enough in the pocket). */
  error?: string | null;
  testId?: string;
};

/**
 * The payment-failed screen (design board F_Failed), shown over the flow the person was in. It is
 * used only when the hub reported the payment as failed, or the server refused it before any
 * payment was made, so "nothing was taken" is a fact read from the network, not a hope.
 */
export function PaymentFailed({ name, handle, amount, pocketNow, retryLabel, onRetry, progress = null, error = null, testId = "payment-failed" }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The screen replaces what the person was looking at: move focus to it, as a new page would.
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <div className="fail-screen" role="region" aria-labelledby="fail-title" data-testid={testId}>
      <div className="phone">
        <Scene height={316} bg="var(--sakura-light)" pattern="/art/f_failed-bg.svg" art="/art/f_failed-1.svg"
          back={{ href: `/${handle}`, label: `Back to ${name}'s page` }} tate="もう一度" />
        <main className="status-body">
          <h1 id="fail-title" ref={heading} tabIndex={-1} className="display status-title" style={{ paddingRight: 0, fontSize: 22.5 }}>That didn&apos;t go through</h1>
          <p className="status-sub">It couldn&apos;t reach {name} this time, so it stopped before anything was taken. It happens now and then.</p>
          <div className="still-card">
            <span className="still-icon"><Svg svg={WALLET} /></span>
            <div>
              <strong className="display">{amount} is still in your pocket</strong>
              {pocketNow && <span data-testid="pocket-now">Pocket now {pocketNow}</span>}
            </div>
          </div>
          <div className="how-list">
            <h2>Before you try again</h2>
            <ol>
              <li><span className="dot-icon fuji"><Svg svg={NO_SIGNAL} /></span><span>Check you have signal or Wi-Fi.</span></li>
              <li><span className="dot-icon yuzu"><Svg svg={RETRY_SMALL} /></span><span>Tap try again. That attempt is over, so you&apos;re only charged once.</span></li>
            </ol>
          </div>
          <div className="status-actions">
            {progress && <p className="hint" role="status" aria-live="polite">{progress}</p>}
            {error && <div className="alert" role="alert">{error}</div>}
            <button type="button" className="btn" disabled={Boolean(progress)} onClick={onRetry}><Svg svg={RETRY} />{retryLabel}</button>
            <Link href={`/${handle}`} className="btn second plain">Back to {name}&apos;s page</Link>
          </div>
        </main>
      </div>
    </div>
  );
}

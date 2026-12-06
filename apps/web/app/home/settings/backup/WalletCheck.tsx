"use client";

import { formatCkb } from "@tsunagu/core";
import { useWalletFunding } from "../../../_ui/WalletFunding";
import type { PocketSettings } from "@/lib/pocket-client";

/** "Check this one thing now": the wallet the money comes back to still opens (connect it, see it). */
export function WalletCheck({ settings }: { settings: PocketSettings }) {
  const funding = useWalletFunding(settings);
  const { wallet, connecting, problem, connect } = funding;
  return (
    <section className="card" aria-labelledby="check-title" style={{ gap: 10 }} data-testid="wallet-check">
      <h2 id="check-title" className="label" style={{ margin: 0 }}>Check this one thing now</h2>
      <p className="sub" style={{ margin: 0 }}>Your money comes back to your CKB wallet: make sure you can still open it.</p>
      {wallet ? (
        <p className="lead" role="status" data-testid="wallet-check-ok" style={{ margin: 0 }}>It opens. {formatCkb(wallet.balance)} CKB in it now.</p>
      ) : (
        <>
          <button type="button" className="btn" disabled={connecting} onClick={() => void connect("joyid")}>{connecting ? "Opening…" : "Check my CKB wallet"}</button>
          {settings.testWallet && <button type="button" className="see-all" style={{ background: "none", border: 0, padding: 0, alignSelf: "flex-start" }} onClick={() => void connect("test-key")}>Use the test wallet instead</button>}
        </>
      )}
      {problem && <div className="alert" role="alert">{problem}</div>}
    </section>
  );
}

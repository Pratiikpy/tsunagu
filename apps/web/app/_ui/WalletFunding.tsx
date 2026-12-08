"use client";

import { formatCkb } from "@tsunagu/core";
import { useRef, useState } from "react";
import type { PocketSettings } from "@/lib/pocket-client";
import { connectWallet, walletFunding, type ConnectedWallet, type FundingSource, type WalletKind } from "@/lib/wallet";
import { friendlyError, PersonError } from "@/lib/person-error";

const WALLET_NAME: Record<WalletKind, string> = { joyid: "JoyID", "test-key": "the test wallet" };

function shortAddress(a: string): string {
  return a.length > 20 ? `${a.slice(0, 10)}…${a.slice(-6)}` : a;
}

/**
 * The person's own CKB wallet, for funding a pocket (T-8). `source()` returns the funding source
 * for openFunded; while the hub's funding transaction waits for the wallet, `approval` is set and
 * the panel shows the Approve button, so the wallet's window opens from a tap.
 */
export function useWalletFunding(settings: PocketSettings) {
  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [approval, setApproval] = useState<null | (() => void)>(null);
  const cancel = useRef<null | ((e: Error) => void)>(null);

  async function connect(kind: WalletKind) {
    setConnecting(true); setProblem(null);
    try {
      setWallet(await connectWallet(kind, settings.network));
    } catch (e) {
      setProblem(friendlyError(e, "Your wallet didn't connect"));
    } finally {
      setConnecting(false);
    }
  }

  async function source(): Promise<FundingSource | undefined> {
    if (!wallet) return undefined;
    return walletFunding(wallet, () => new Promise<void>((resolve, reject) => {
      cancel.current = reject;
      setApproval(() => () => { setApproval(null); cancel.current = null; resolve(); });
    }));
  }

  function decline() {
    setApproval(null);
    cancel.current?.(new PersonError("You didn't approve it, so nothing left your wallet."));
    cancel.current = null;
  }

  return { wallet, connecting, problem, approval, connect, source, decline };
}

type Funding = ReturnType<typeof useWalletFunding>;

/** Connect a wallet, show it, and the Approve step while a funding waits for it. */
export function WalletPanel({ funding, settings, amount }: { funding: Funding; settings: PocketSettings; amount?: bigint }) {
  const { wallet, connecting, problem, approval } = funding;
  if (approval && wallet) {
    return (
      <div className="card" data-testid="wallet-approve">
        <span className="label">One approval</span>
        <p className="lead">Your pocket is ready to be filled{amount ? ` with ${formatCkb(amount)} CKB` : ""}. Approve it in {WALLET_NAME[wallet.kind]}.</p>
        <button type="button" className="btn" onClick={approval}>Approve in {wallet.kind === "joyid" ? "JoyID" : "the test wallet"}</button>
        <button type="button" className="btn second" onClick={funding.decline}>Not now</button>
      </div>
    );
  }
  if (wallet) {
    const short = amount !== undefined && wallet.balance < amount;
    return (
      <div className="card" data-testid="wallet-connected">
        <span className="label">Paid from your wallet</span>
        <div className="kv"><span>{wallet.kind === "joyid" ? "JoyID" : "Test wallet"}</span><strong title={wallet.address}>{shortAddress(wallet.address)}</strong></div>
        <div className="kv"><span>In your wallet</span><strong data-testid="wallet-balance">{formatCkb(wallet.balance)} CKB</strong></div>
        {short && <p className="sub" role="alert">Your wallet holds less than {formatCkb(amount)} CKB. Add CKB to it, or choose a smaller amount.</p>}
      </div>
    );
  }
  return (
    <div className="card" data-testid="wallet-connect">
      <span className="label">Fill your pocket from your CKB wallet</span>
      <p className="sub">Your wallet pays for the pocket once. When you close it, everything goes back to the same wallet.</p>
      {settings.network !== "dev" && (
        <button type="button" className="btn second" disabled={connecting} onClick={() => funding.connect("joyid")}>{connecting ? "Waiting for JoyID…" : "Connect JoyID"}</button>
      )}
      {settings.testWallet && (
        <button type="button" className="btn second" disabled={connecting} onClick={() => funding.connect("test-key")}>
          {settings.network === "dev" ? "Use the test wallet (development chain)" : "Use a QA test wallet (testnet)"}
        </button>
      )}
      {problem && <div className="alert" role="alert">{problem}</div>}
    </div>
  );
}

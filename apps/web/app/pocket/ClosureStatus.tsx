"use client";

import { formatAmount, type AssetId } from "@tsunagu/core";
import { explorerTxUrl, type ChannelClosure, type Pocket, type PocketChain } from "@tsunagu/pocket";
import { useEffect, useState } from "react";
import { LocalTime } from "../_ui/LocalTime";

/** How often the closed pocket answers the network and reads the chain again. */
const FOLLOW_MS = 15_000;

const assetId = (c: ChannelClosure): AssetId => (!c.asset ? "ckb" : c.asset.name === "wBTC" ? "wbtc" : "rusd");

/**
 * Where a closed pocket's money is, read from the chain (audit 09 P1-1). While this is open the
 * pocket answers the network itself: after a force close the hub's watchtower needs this pocket's
 * signature to send its share home, so the money is never said to be back until the chain shows the
 * transactions that paid the person's own address, which are linked as proof.
 */
export function ClosureStatus({ pocket, chain }: { pocket: Pocket; chain: PocketChain }) {
  const [closures, setClosures] = useState<ChannelClosure[] | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  useEffect(() => {
    let stopped = false;
    const round = async () => {
      await pocket.answerWatchtower().catch(() => undefined);
      const read = await pocket.closures().catch(() => null);
      if (stopped) return;
      setUnreadable(read === null);
      if (read) setClosures(read);
    };
    void round();
    const t = setInterval(() => { void round(); }, FOLLOW_MS);
    return () => { stopped = true; clearInterval(t); };
  }, [pocket]);

  if (!closures) return <p className="hint" role="status" data-testid="closure-reading">{unreadable ? "Tsunagu can't read the network right now. Your money is safe; this checks again shortly." : "Checking where your money is on the network…"}</p>;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {closures.map((c) => <ClosureCard key={c.channelId} closure={c} chain={chain} />)}
    </div>
  );
}

function ClosureCard({ closure: c, chain }: { closure: ChannelClosure; chain: PocketChain }) {
  const asset = assetId(c);
  const what = asset === "ckb" ? "CKB" : c.asset?.name ?? "tokens";
  const who = c.byYou ? "You took this pocket's money out." : "Tsunagu's hub closed this pocket on the network, without your pocket.";
  return (
    <div className="card" data-testid="closure" data-stage={c.stage} data-channel-id={c.channelId} data-arrived={c.arrived.toString()} style={{ gap: 8 }}>
      <span className="label">
        {c.stage === "returned" ? `Your ${what} is back in your wallet` : c.stage === "closing" ? `Your ${what} pocket is closing` : `Your ${what} is on its way back`}
      </span>
      {c.stage === "closing" && <p className="lead">{who} The network hasn&apos;t confirmed the close yet. Nothing to do: keep this page open or come back later.</p>}
      {c.stage === "waiting" && (
        <p className="lead">
          {who} The network now holds it for a safety wait before your pocket can claim it
          {c.waitEndsAt ? <> (until about <LocalTime iso={new Date(c.waitEndsAt).toISOString()} />)</> : null}. Then your pocket signs it home to your wallet, but only while Tsunagu is open, so open it again after that time.
        </p>
      )}
      {c.stage === "returning" && <p className="lead">Your pocket signed the return. The network is sending it to your wallet now.</p>}
      {c.stage === "returned" && (
        <p className="lead" data-testid="closure-arrived">
          {formatAmount(c.arrived, asset)} arrived at the address your money came from.
        </p>
      )}
      {c.needsFeeReserve && <p className="hint" role="status">Your pocket can&apos;t pay the network fee for this step yet ({c.needsFeeReserve}). Add a little CKB to its fee reserve and it tries again.</p>}
      {c.problem && c.stage !== "returned" && <p className="hint" role="status" data-testid="closure-problem">Your pocket couldn&apos;t sign the return this time ({c.problem}). It tries again every few seconds while this page is open; your money stays safe on the network meanwhile.</p>}
      {c.proofTxs.length > 0 && (
        <p className="sub" style={{ margin: 0 }} data-testid="closure-proof">
          On the network:{" "}
          {c.proofTxs.map((tx, i) => {
            const url = explorerTxUrl(chain, tx);
            const short = `${tx.slice(0, 10)}…${tx.slice(-6)}`;
            return <span key={tx}>{i > 0 ? ", " : ""}{url ? <a href={url} target="_blank" rel="noopener noreferrer">{short}</a> : <code title={tx}>{short}</code>}</span>;
          })}
        </p>
      )}
    </div>
  );
}

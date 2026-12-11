"use client";

import { formatAmount, formatCkb, parseCkb, shouldBuyNext, type AssetId } from "@tsunagu/core";
import type { Pocket } from "@tsunagu/pocket";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { buyChapter, openChapter } from "@/lib/metered-client";
import { getPocket, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { Scene } from "../../_ui/Scene";
import { LocalPrice } from "../../_ui/LocalPrice";
import { friendlyError, PersonError } from "@/lib/person-error";
import { isNoPocket, NoPocketError } from "@/lib/no-pocket";
import { SetUpPocket } from "../../_ui/SetUpPocket";

type Chapter = { title: string; durationMs: number; owned: boolean;
  /** Opened while it was free: kept, though the creator has since made it paid (ADR-42). */
  kept?: boolean };
type Props = {
  handle: string; name: string; blockId: string; title: string; kind: "audio" | "video"; price: string; firstFree: boolean; chapters: Chapter[];
  signedIn: boolean; isCreator: boolean; settings: PocketSettings; rpId: string;
  /** What the price is in. */
  asset: AssetId;
};

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * Plays chapter by chapter. The next chapter is bought a few seconds before it is needed, only
 * while the total stays within the listener's own cap; stopping costs at most one chapter.
 */
export function Player({ asset, handle, name, blockId, title, kind, price, firstFree, chapters, signedIn, isCreator, settings, rpId }: Props) {
  const unit = BigInt(price);
  const fmt = (v: bigint) => formatAmount(v, asset);
  // The free first chapter is everyone's, signed in or not (QA area H: a visitor could not play it).
  const [owned, setOwned] = useState(chapters.map((c, i) => c.owned || (i === 0 && firstFree)));
  const [urls, setUrls] = useState<Array<string | null>>(chapters.map(() => null));
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [paying, setPaying] = useState(true);
  const [spent, setSpent] = useState(0n);
  const [cap, setCap] = useState(formatCkb(unit * 3n).replace(/,/g, ""));
  const [heard, setHeard] = useState(0);
  const [done, setDone] = useState<null | "stopped" | "finished" | "cap">(null);
  const [position, setPosition] = useState(0);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pocket = useRef<Pocket | null>(null);
  const spentRef = useRef(0n);
  // A raised cap applies at once, before the input's new value has re-rendered.
  const capOverride = useRef<bigint | null>(null);
  const buying = useRef(false);
  const media = useRef<HTMLAudioElement & HTMLVideoElement>(null);
  const capValue = ((): bigint => { try { return parseCkb(cap); } catch { return 0n; } })();
  useEffect(() => () => { for (const u of urls) if (u) URL.revokeObjectURL(u); }, [urls]);

  // One promise per chapter: a chapter ending while the next one's payment is still going waits for
  // that same payment instead of starting a second one.
  const inFlight = useRef(new Map<number, Promise<string | null>>());
  const opened = useRef(new Map<number, string>());
  function ensure(i: number): Promise<string | null> {
    const ready = opened.current.get(i);
    if (ready) return Promise.resolve(ready);
    const pending = inFlight.current.get(i);
    if (pending) return pending;
    const p = fetchChapter(i).finally(() => inFlight.current.delete(i));
    inFlight.current.set(i, p);
    return p;
  }

  async function fetchChapter(i: number): Promise<string | null> {
    let justBought: string | undefined;
    if (!owned[i]) {
      if (!pocket.current || spentRef.current + unit > (capOverride.current ?? capValue)) return null;
      buying.current = true;
      setStep(`Paying ${fmt(unit)} for chapter ${i + 1}…`);
      try {
        const { status, paymentHash } = await buyChapter(pocket.current, blockId, i);
        if (status !== "Success") throw new PersonError(status === "Failed" ? "That chapter's payment didn't go through. Nothing was taken." : `Your payment is on its way to ${name}; this chapter opens when it lands.`);
        justBought = paymentHash;
        spentRef.current += unit;
        setSpent(spentRef.current);
        setOwned((o) => o.map((v, j) => (j === i ? true : v)));
      } finally { buying.current = false; setStep(null); }
    }
    const url = await openChapter(blockId, i, pocket.current, justBought);
    opened.current.set(i, url);
    setUrls((u) => u.map((v, j) => (j === i ? url : v)));
    return url;
  }

  async function handleStart(startAt = current, raiseCapBy = 0n) {
    setError(null);
    if (startAt !== current) setCurrent(startAt);
    const effectiveCap = capValue + raiseCapBy;
    if (raiseCapBy > 0n) setCap(formatCkb(effectiveCap).replace(/,/g, ""));
    capOverride.current = raiseCapBy > 0n ? effectiveCap : null;
    try {
      // A visitor without a pocket plays the free first chapter as it is; nothing is paid.
      if (!pocket.current && !(owned[startAt] && !signedIn)) {
        setStep("Unlocking your pocket: approve with your face, fingerprint or screen lock…");
        pocket.current = await getPocket(settings, await unlockKitKey(rpId), false);
        if (!pocket.current?.channelId) throw new NoPocketError();
      }
      setPaying(true); setDone(null);
      const url = await ensure(startAt);
      if (!url) { setDone("cap"); return; }
      setPlaying(true);
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't play. Try again."));
    }
  }

  // Start the element once its chapter's URL is ready.
  useEffect(() => {
    const el = media.current;
    if (!el || !playing || !urls[current]) return;
    if (el.src !== urls[current]) { el.src = urls[current] as string; }
    void el.play().catch(() => undefined);
  }, [playing, current, urls]);

  async function handleTime() {
    const el = media.current;
    if (!el) return;
    setPosition(el.currentTime);
    const left = (el.duration || 0) - el.currentTime;
    const next = current + 1;
    if (paying && !buying.current && !inFlight.current.has(next) && shouldBuyNext({ nextIndex: next, chapters: chapters.length, nextIsPaid: owned[next] ?? true, secondsLeftInCurrent: left, spent: spentRef.current, price: unit, cap: capOverride.current ?? capValue })) {
      await ensure(next).catch((e: unknown) => setError(friendlyError(e, "The next chapter couldn't be bought")));
    } else if (owned[next] && !urls[next] && left < 8) {
      await ensure(next).catch(() => undefined);
    }
  }

  async function handleEnded() {
    setHeard((h) => Math.max(h, current + 1));
    const next = current + 1;
    if (next >= chapters.length) { setPlaying(false); setDone("finished"); return; }
    if (!signedIn) { setPlaying(false); setDone("stopped"); return; }
    const url = paying ? await ensure(next).catch(() => null) : null;
    if (!url) { setPlaying(false); setDone(paying ? "cap" : "stopped"); return; }
    setCurrent(next);
  }

  function handleStop() {
    media.current?.pause();
    setPaying(false); setPlaying(false);
    setHeard((h) => Math.max(h, current + 1));
    setDone("stopped");
  }

  const total = chapters.reduce((s, c) => s + c.durationMs, 0);
  if (done) {
    const paidCount = Number(spent / unit);
    return (
      <>
      <Scene height={252} bg="var(--matcha-light)" patternArt="/art/boardfplayerdone-1.svg" art="/art/boardfplayerdone-2.svg" tate="おわり"
        back={{ href: `/${handle}`, label: `Back to ${name}'s page` }} {...(signedIn ? { seal: { en: "Paid", ja: "支払済" } } : {})} />
      <main className="status-body" data-testid="player-done" data-spent={spent.toString()}>
        <h1 className="display status-title beside-seal">Thanks for listening!</h1>
        {!signedIn && (
          <>
            <p style={{ margin: 0 }}>That was the free chapter. The rest is {fmt(unit)} a chapter, paid as you listen from a Tsunagu pocket.</p>
            <Link href={`/start?next=${encodeURIComponent(`/${handle}/listen?b=${blockId}`)}`} className="btn">Get a pocket to keep listening</Link>
            <Link href={`/${handle}`} className="btn second plain">{name}&apos;s page</Link>
          </>
        )}
        {signedIn && <>
        <p style={{ margin: 0 }}>{fmt(spent)} paid this time.</p>
        <div className="card" style={{ gap: 6 }}>
          <div className="kv"><span>Chapters heard</span><strong>{Math.max(heard, 1)} of {chapters.length}</strong></div>
          <div className="kv"><span>Paid this time</span><strong>{paidCount} × {formatCkb(unit)} = {fmt(spent)}</strong></div>
          <span className="sub">{done === "cap" ? "You reached your spend cap, so nothing more was taken." : done === "finished" ? "That's the whole story." : `You stopped in chapter ${current + 1}; nothing more was taken.`}</span>
        </div>
        {current + 1 < chapters.length && (
          <button type="button" className="btn" onClick={() => {
            const next = current + 1;
            // Resuming pays for exactly the next chapter, so the cap rises by that one chapter if it was reached.
            const raise = done === "cap" && !owned[next] ? unit : 0n;
            setDone(null);
            void handleStart(next, raise);
          }}>Resume at chapter {current + 2}{owned[current + 1] ? "" : ` · ${fmt(unit)}`}</button>
        )}
        <Link href={`/${handle}`} className="btn second plain">{name}&apos;s page</Link>
        </>}
      </main>
      </>
    );
  }

  return (
    <>
    <Scene height={kind === "video" ? 124 : 298} bg="var(--fuji-light)" patternArt="/art/boardfplayer-1.svg" {...(kind === "video" ? {} : { art: "/art/boardfplayer-2.svg" })}
      tate={playing ? "再生中" : "少しずつ"} back={{ href: `/${handle}`, label: `Back to ${name}'s page` }} />
    <main className="status-body" data-testid="player" data-spent={spent.toString()}>
      <div>
        <h1 className="display status-title">{title}</h1>
        <span className="sub">{kind === "video" ? "Video" : "Audio"} by {name} · {chapters.length} chapters · {clock(total / 1000)}</span>
      </div>
      {kind === "video"
        ? <video ref={media} controls playsInline onTimeUpdate={() => void handleTime()} onEnded={() => void handleEnded()} style={{ width: "100%", borderRadius: 14 }} />
        // The browser's grey bar didn't belong on the page (fan audit F-24): the chapter's progress is drawn here instead.
        : <>
          <audio ref={media} onTimeUpdate={() => void handleTime()} onEnded={() => void handleEnded()} hidden />
          <div className="player-bar" data-testid="player-bar" aria-hidden="true">
            <span className="player-chapter">{chapters[current]?.title ?? ""}</span>
            <span className="player-track"><span className="player-fill" style={{ width: `${Math.min(100, (position * 100000) / Math.max(1, chapters[current]?.durationMs ?? 1))}%` }} /></span>
            <span className="player-time">{clock(position)} / {clock((chapters[current]?.durationMs ?? 0) / 1000)}</span>
          </div>
        </>}
      <div className="card" style={{ gap: 6 }}>
        <div className="kv"><strong>{fmt(unit)} per chapter<LocalPrice shannons={unit} asset={asset} /></strong><strong data-testid="player-spent">{fmt(spent)} so far</strong></div>
        <label className="kv"><span>Spend at most</span><span style={{ display: "flex", alignItems: "center", gap: 6 }}><input aria-label={`Spend cap (${asset === "ckb" ? "CKB" : "RUSD"})`} inputMode="decimal" value={cap} onChange={(e) => setCap(e.target.value)} style={{ width: 90, height: 40, borderRadius: 12, border: "var(--outline)", padding: "0 10px", font: "inherit", fontWeight: 700 }} /> {asset === "ckb" ? "CKB" : "RUSD"}</span></label>
        <span className="sub">{unit > 0n && capValue >= unit
          ? `That's ${capValue / unit} paid chapter${capValue / unit === 1n ? "" : "s"}, then it pauses itself. Each chapter is paid just before it starts, so stopping early costs at most that one.`
          : "It pauses itself there. Each chapter is paid just before it starts, so stopping early costs at most that one."}</span>
      </div>
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
        {chapters.map((c, i) => (
          <li key={i} className="kv" data-testid="chapter" data-owned={owned[i] ? "yes" : "no"}>
            <span>{i + 1}. {c.title} <span className="sub">{clock(c.durationMs / 1000)}</span></span>
            <span className="sub">{i === current && playing ? `Playing ${clock(position)}` : i === 0 && firstFree ? "Free" : chapters[i]?.kept ? "Yours, free" : owned[i] ? "Paid" : `${fmt(unit)}`}</span>
          </li>
        ))}
      </ol>
      {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {error && (isNoPocket(error) ? <SetUpPocket back={`/${handle}/listen?b=${blockId}`} label="Set up my pocket" /> : <div className="alert" role="alert">{error}</div>)}
      {isCreator ? <p className="hint">This is your own story.</p>
        : !signedIn && !(owned[current] && current === 0) ? <Link href={`/start?next=${encodeURIComponent(`/${handle}/listen?b=${blockId}`)}`} className="btn">Get a Tsunagu pocket to listen</Link>
        : playing ? <button type="button" className="btn second plain" onClick={handleStop}>Pause · stop paying</button>
        : <button type="button" className="btn" disabled={Boolean(step)} onClick={() => void handleStart()}>{owned[current] ? (!signedIn ? "Play the free chapter" : "Play") : `Play · ${fmt(unit)}`}</button>}
    </main>
    </>
  );
}

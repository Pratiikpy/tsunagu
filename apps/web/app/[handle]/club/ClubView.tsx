"use client";

import { formatAmount, RENEW_OPENS_MS, type AssetId } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { MemberView } from "@/lib/memberships";
import { getPocket, payRequest, pocketNow, spendable, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { PaymentFailed } from "../../_ui/PaymentFailed";
import { WaitingNotice } from "../../_ui/WaitingNotice";
import { LocalTime } from "../../_ui/LocalTime";
import { LocalPrice } from "../../_ui/LocalPrice";
import { Scene } from "../../_ui/Scene";
import { Svg } from "../../_ui/Svg";
import { friendlyError, PersonError } from "@/lib/person-error";
import { isNoPocket, NoPocketError } from "@/lib/no-pocket";
import { SetUpPocket } from "../../_ui/SetUpPocket";
import { send } from "@/lib/send";
import { PayFooter } from "../../_ui/PayFooter";

const STAR = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linejoin="round"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>';
const BELL = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2E2430" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/></svg>';

/** The club's scenes: join (F_Club), member (F_ClubJoined), renew (F_ClubRenew). */
const CLUB_SCENES = {
  join: { height: 300, bg: "var(--sakura-light)", patternArt: "/art/boardfclub-1.svg", art: "/art/boardfclub-2.svg", tate: "会員" },
  joined: { height: 270, bg: "var(--sakura-light)", patternArt: "/art/boardfclubjoined-1.svg", art: "/art/boardfclubjoined-2.svg", tate: "入会", seal: { en: "Paid", ja: "支払済" } },
  renew: { height: 300, bg: "var(--yuzu-light)", patternArt: "/art/boardfclubrenew-1.svg", art: "/art/boardfclubrenew-2.svg", tate: "更新" },
} as const;

type Props = {
  handle: string; name: string; blockId: string; title: string; price: string; perks: string[]; description: string; members: number;
  member: MemberView | null; signedIn: boolean;
  /** Signed in with a pocket somewhere: without one, setting it up is the main action (F-3). */
  hasPocket?: boolean; isCreator: boolean; settings: PocketSettings; rpId: string;
  /** What the price is in. */
  asset: AssetId;
};

const POLL_MS = 4000;

export function ClubView({ asset, handle, name, blockId, title, price, perks, description, members, member, signedIn, hasPocket = true, isCreator, settings, rpId }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paidHere, setPaidHere] = useState(false);
  /** The request paid from this page, followed while it is on its way. */
  const [paidRequest, setPaidRequest] = useState<string | null>(null);
  /** The hub read the payment as failed: the F_Failed screen, with what the pocket holds now. */
  const [failed, setFailed] = useState<{ pocketNow: bigint | null } | null>(null);
  const cost = formatAmount(BigInt(price), asset);
  const state = member?.state ?? "joining";
  const watching = Boolean(member?.paying) || (paidHere && !member?.paying && (state === "joining" || state === "renew_due" || state === "grace" || state === "lapsed"));
  useEffect(() => {
    if (!watching) return;
    const t = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [watching, router]);
  useEffect(() => { if (state === "active") setPaidHere(false); }, [state]);

  async function handlePay() {
    setError(null);
    try {
      setStep("Unlocking your pocket: approve with your face, fingerprint or screen lock…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new NoPocketError();
      const have = await spendable(pocket, asset);
      if (have < BigInt(price)) throw new PersonError(`Your pocket has ${formatAmount(have, asset)} ready; this needs ${formatAmount(BigInt(price), asset)}. ${asset === "ckb" ? "Add money" : "Add RUSD"} first.`);
      setStep(`Paying ${cost}…`);
      const r = await fetch(`/api/memberships/${blockId}/pay`, { method: "POST" });
      const j = (await r.json().catch(() => ({}))) as { id?: string; invoice?: string; paymentHash?: string; price?: string; payAsset?: string; error?: string };
      if (!r.ok || !j.invoice || !j.paymentHash || !j.price) throw new PersonError(j.error ?? "That couldn't start. Nothing was charged.");
      if (j.id) setPaidRequest(j.id);
      const status = await payRequest(pocket, { invoice: j.invoice, paymentHash: j.paymentHash, price: j.price, payAsset: j.payAsset });
      if (status === "Failed") { setStep(null); setFailed({ pocketNow: await pocketNow(pocket, asset) }); return; }
      setStep(null);
      setPaidHere(true);
      router.refresh();
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Try again."));
    }
  }

  /** Stopped with time left: resume renewing. Nothing is charged; the paid month runs on. */
  async function handleResume() {
    setError(null);
    setStep("Keeping your membership…");
    const r = await send(`/api/memberships/${blockId}/resume`);
    setStep(null);
    if (!r.ok) { setError(r.error); return; }
    router.refresh();
  }

  async function handleStop() {
    setError(null);
    const r = await send(`/api/memberships/${blockId}/stop`);
    if (!r.ok) { setError(r.error); return; }
    router.refresh();
  }

  const end = member?.periodEnd ?? null;
  const renewOpens = end ? new Date(Date.parse(end) - RENEW_OPENS_MS).toISOString() : null;
  const due = state === "renew_due" || state === "grace";
  if (failed) {
    return <PaymentFailed name={name} handle={handle} amount={cost} pocketNow={failed.pocketNow === null ? null : formatAmount(failed.pocketNow, asset)}
      retryLabel={`Try again: pay ${cost}`} onRetry={() => { setFailed(null); void handlePay(); }} testId="club-failed" />;
  }
  const heading = state === "joining" ? `Join ${title}` : state === "lapsed" ? `Your ${title} membership ended` : due ? `Stay in ${title}?` : state === "cancelled" ? `${title}: you've stopped` : `You're in ${title}!`;
  return (
    <>
    <Scene {...(member?.perks && !due && state !== "cancelled" ? CLUB_SCENES.joined : due || state === "cancelled" ? CLUB_SCENES.renew : CLUB_SCENES.join)}
      back={{ href: `/${handle}`, label: `Back to ${name}'s page` }} />
    <main className="status-body" data-testid="club" data-state={state}>
      <div>
        <h1 className={`display status-title${member?.perks && !due && state !== "cancelled" ? " beside-seal" : ""}`}>{heading}</h1>
        <p className="status-sub" style={{ marginTop: 4 }}>{cost} a month<LocalPrice shannons={price} asset={asset} /> · {members} member{members === 1 ? "" : "s"}</p>
      </div>
      {description && <p style={{ margin: 0 }}>{description}</p>}
      <div className="card perk-card">
        <span className="sub">{member?.perks ? "What you get" : "Members get"}</span>
        <ul>{perks.map((p) => <li key={p}><span className="dot-icon yuzu"><Svg svg={STAR} /></span>{p}</li>)}</ul>
      </div>
      {member?.perks && end && (
        <div className="info-row yuzu" data-testid="club-period"><span className="dot-icon"><Svg svg={BELL} /></span><p>
          {state === "cancelled" ? <>You&apos;ve stopped renewing. Your perks last until <LocalTime iso={end} style="date" />. Keeping your membership charges nothing now: the next month waits for your approval when renewal opens.</>
            : state === "grace" ? <>Your month ended <LocalTime iso={end} style="date" />. Approve within three days to keep your perks.</>
            : due ? <>This month ends <LocalTime iso={end} style="date" />. Nothing is taken unless you approve.</>
            : <>Paid through <LocalTime iso={end} style="date" />. Renewal opens <LocalTime iso={renewOpens as string} style="date" /> and waits for your approval in <Link href="/clubs">My clubs</Link>, from your pocket. Nothing is taken automatically.</>}
        </p></div>
      )}
      {state === "lapsed" && end && !watching && (
        <div className="info-row yuzu" data-testid="club-lapsed"><span className="dot-icon"><Svg svg={BELL} /></span><p>
          You were a member for {member?.monthsPaid} month{member?.monthsPaid === 1 ? "" : "s"}; your last month ended <LocalTime iso={end} style="date" />. Joining again starts a new month the day you pay.
        </p></div>
      )}
      {(state === "joining" || state === "lapsed") && !watching && <div className="info-row yuzu"><span className="dot-icon"><Svg svg={BELL} /></span><p><strong>You approve each month with one tap.</strong> Nothing is taken automatically.</p></div>}
      {watching && (paidRequest
        ? <WaitingNotice requestId={paidRequest} name={name} amount={cost} />
        : <p className="hint" role="status">Your payment is on its way. This page updates when it lands.</p>)}
      {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
      {error && (isNoPocket(error) ? <SetUpPocket back={`/${handle}/club?b=${blockId}`} label="Set up my pocket" /> : <div className="alert" role="alert">{error}</div>)}
      <div className="status-actions">
      {!isCreator && !watching && (state === "joining" || state === "lapsed" || due) && (
        <PayFooter payee={name} amount={BigInt(price)} asset={asset} feeBasisPoints={settings.platformFeeBasisPoints} item={`${title}, one month`} payingFrom={signedIn && hasPocket} />
      )}
      {isCreator ? <p className="hint">This is your own club.</p>
        : !signedIn ? <Link href={`/start?next=${encodeURIComponent(`/${handle}/club?b=${blockId}`)}`} className="btn">Get a Tsunagu pocket to join</Link>
        : watching ? null
        : !hasPocket && (state === "joining" || state === "lapsed") ? <SetUpPocket asButton back={`/${handle}/club?b=${blockId}`} label={`Set up my pocket to join for ${cost}`} />
        : state === "joining" || state === "lapsed" ? <button type="button" className="btn" disabled={Boolean(step)} onClick={handlePay}>{state === "lapsed" ? `Join again for ${cost}` : `Join for ${cost}`}</button>
        : state === "cancelled" ? <button type="button" className="btn" disabled={Boolean(step)} onClick={handleResume}>Keep my membership</button>
        : due ? (
          <>
            <button type="button" className="btn" disabled={Boolean(step)} onClick={handlePay}>Approve {cost}</button>
            <button type="button" className="btn second plain" disabled={Boolean(step)} onClick={handleStop}>Not this month</button>
          </>
        ) : <button type="button" className="btn second plain" disabled={Boolean(step)} onClick={handleStop} data-testid="club-stop">{end ? <span>End my membership after <LocalTime iso={end} style="date" /></span> : "End my membership"}</button>}
        {signedIn && !isCreator && !watching && state !== "joining" && <Link href={`/${handle}`} className="btn second plain" data-testid="club-back">Back to {name}&apos;s page</Link>}
      </div>
    </main>
    </>
  );
}

"use client";

import { formatAmount, isFull, NO_JOIN_SETUP, type Avatar, type JoinSetup } from "@tsunagu/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { CampaignView } from "@/lib/campaigns";
import { joinGroupOrder, payingChannel } from "@/lib/group-order-client";
import { getPocket, pocketNow, unlockKitKey, type PocketSettings } from "@/lib/pocket-client";
import { PaymentFailed } from "../../../_ui/PaymentFailed";
import { ClosedOrder, type ClosedOrderData } from "./ClosedOrder";
import { ICONS as JOIN } from "../../../_boards/V3Join";
import { ICONS as HELD } from "../../../_boards/V3Held";
import { ICONS as FILLED } from "../../../_boards/V3Filled";
import { Svg } from "../../../_ui/Svg";
import { AmountBar } from "../../../_ui/AmountBar";
import { CreatorAvatar } from "../../../_ui/CreatorAvatar";
import { LocalTime } from "../../../_ui/LocalTime";
import { Scene } from "../../../_ui/Scene";
import { Thread } from "../../../_ui/Thread";
import { LocalPrice } from "../../../_ui/LocalPrice";
import { CreatorMoney } from "../../../_ui/CreatorMoney";
import type { CreatorPrice } from "../../../_ui/creator-price";
import { ShareButton } from "../../ShareButton";
import { friendlyError, PersonError } from "@/lib/person-error";
import { isNoPocket, NoPocketError } from "@/lib/no-pocket";
import { SetUpPocket } from "../../../_ui/SetUpPocket";
import { useDraft } from "../../../_ui/useDraft";
import { DeliveryStep, HoldCovers, JoinQuestions } from "./JoinExtras";
import { COMES_BACK, SHOWS_NEXT_OPEN } from "../../../_ui/reassure";
import { PayFooter } from "../../../_ui/PayFooter";

type Props = {
  view: CampaignView; avatar: Avatar; hasTreat: boolean; place: { status: string; position: number; amount: string | null } | null; signedIn: boolean;
  /** Signed in with a pocket somewhere: without one, setting it up is the main action (F-3). */
  hasPocket?: boolean; isCreator: boolean; settings: PocketSettings; rpId: string;
  /** Her price in her own money (ADR-223): the price per place (or a goal's smallest share) and a goal's target. */
  ownMoney?: { unit: CreatorPrice | null; target: CreatorPrice | null } | null;
  /** Set once the order no longer takes joins: why and when it closed, and where to go next (F_Expired). */
  closed: ClosedOrderData | null;
  /** What the organizer asks each joiner, and how many one person may take (ADR-192). */
  joinAsk?: JoinSetup;
  /** The organizer's record from real rows, or null for a first order. */
  record?: string | null;
  /** This joiner's own delivery step once it filled. */
  delivery?: { participantId: string; shippedAt: string | null; shipNote: string | null; receivedAt: string | null; option: string | null; quantity: number } | null;
};
const POLL_MS = 3000;

/** The status screens after joining: held (V3Held), paid (V3Filled) and returned (V3Refund). */
const AFTER = {
  held: { bg: "var(--matcha-light)", patternArt: "/art/boardv3held-1.svg", art: "/art/boardv3held-2.svg", height: 330, tate: "預かり中", seal: { en: "Held", ja: "預かり" } },
  paid: { bg: "var(--yuzu-light)", patternArt: "/art/boardv3filled-1.svg", art: "/art/boardv3filled-2.svg", height: 266, tate: "成立", seal: { en: "Paid", ja: "支払済" } },
  back: { bg: "var(--fuji-light)", pattern: "/art/boardv3refund-bg.svg", art: "/art/boardv3refund-1.svg", height: 318, tate: "返金", seal: { en: "Returned", ja: "返金済" } },
} as const;

export function JoinOrder({ view, avatar, hasTreat, place, signedIn, hasPocket = true, isCreator, settings, rpId, closed, joinAsk = NO_JOIN_SETUP, record = null, delivery = null, ownMoney = null }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** This device's join just failed at the hub: what the pocket holds now, for the F_Failed screen. */
  const [joinFailed, setJoinFailed] = useState<{ pocketNow: bigint | null } | null>(null);
  /** A new try after a failed one is held or on its way; the page's record catches up on refresh. */
  const [rejoined, setRejoined] = useState(false);
  const isGoal = view.kind === "goal" && view.targetAmount !== null;
  const fmt = (v: bigint) => formatAmount(v, view.assetId);
  const minShare = BigInt(view.unitPrice);
  const shares = isGoal ? [1n, 2n, 5n, 10n].map((m) => minShare * m) : [minShare];
  // What the fan picked and typed is kept while they sign up or open a pocket and come back (ADR-171).
  const [draft, setDraft, clearDraft] = useDraft(`order:${view.id}`, { share: "", quantity: "", option: "", contact: "" });
  const share = shares.find((s) => s.toString() === draft.share) ?? shares[1] ?? minShare;
  const setShare = (s: bigint) => setDraft({ share: s.toString() });
  const back = `/${view.handle}/order/${view.id}`;
  const left = Math.max(0, view.target - view.joined);
  const quantity = Math.max(1, Number.parseInt(draft.quantity, 10) || 1);
  const setQuantity = (q: number) => setDraft({ quantity: String(q) });
  const option = draft.option;
  const setOption = (o: string) => setDraft({ option: o });
  const contact = draft.contact;
  const setContact = (c: string) => setDraft({ contact: c });
  const units = isGoal ? 1 : Math.min(quantity, Math.max(1, left));
  const price = isGoal ? share : minShare * BigInt(units);
  const closes = <LocalTime iso={view.deadline} style="weekdayDateTime" />;
  const open = (view.status === "open" || view.status === "filled") && Date.parse(view.deadline) > Date.now();
  // A group order takes no one past its target (ADR-34); a goal keeps taking support until the
  // creator confirms it, as going past a goal's amount is normal.
  const full = view.kind === "group_order" && isFull(view);
  const mine = place?.status;
  /** This person's bead is on the thread: their money is held and counted. */
  const onThread = mine === "held" && Boolean(place?.position) && (place?.position ?? 0) <= view.joined;
  /** What this person holds or paid: their own share in a goal, not the share picker's default (D-3). */
  const yours = place?.amount ? BigInt(place.amount) : price;
  const pageHref = `/${view.handle}`;
  const backTo = { href: pageHref, label: `Back to ${view.creatorName}'s page` };

  // While this person's money is on its way or held, keep the page current.
  useEffect(() => {
    if (mine !== "joining" && mine !== "held") return;
    const t = setInterval(() => router.refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [mine, router]);

  // Dev chain only: lets the end-to-end test join with a pledge that will not open (blame path).
  useEffect(() => {
    if (!settings.devChain) return;
    (window as unknown as { __tsunaguJoinDishonestly?: () => Promise<void> }).__tsunaguJoinDishonestly = () => handleJoin(false);
  });

  async function handleJoin(honest = true) {
    setError(null);
    try {
      // What the organizer asked is answered before the pocket is unlocked (ADR-192).
      if (joinAsk.options.length && !option) throw new PersonError(`Pick a ${joinAsk.optionLabel.toLowerCase()} first.`);
      if (joinAsk.contactPrompt && !contact.trim()) throw new PersonError(`Answer "${joinAsk.contactPrompt}" first.`);
      setStep("Unlocking your pocket: approve with your face, fingerprint or screen lock…");
      const pocket = await getPocket(settings, await unlockKitKey(rpId), false);
      if (!pocket?.channelId || (await pocket.isClosed())) throw new NoPocketError();
      // Held from the channel in the order's asset: RUSD from the pocket's RUSD.
      const channel = payingChannel(pocket, view.assetId);
      const ready = channel === "ckb" || (await pocket.channel(channel))?.state?.state_name === "ChannelReady";
      const have = ready ? ((await pocket.balance(channel))?.spendable ?? 0n) : 0n;
      if (have < price) throw new PersonError(`Your pocket has ${fmt(have)}; this needs ${fmt(price)}. ${view.assetId === "ckb" ? "Add money" : "Add RUSD"} first.`);
      setStep("Holding your money…");
      const joined = await joinGroupOrder(pocket, view.id, honest, isGoal ? share : undefined, { quantity: units, option: option || null, contact: contact.trim() || null });
      // The hub read the hold as failed: it is over, so nothing is held and a new try can't pay twice.
      if (joined.status === "failed" || joined.status === "refunded" || joined.status === "expired") {
        setJoinFailed({ pocketNow: await pocketNow(pocket, view.assetId) });
      } else {
        setJoinFailed(null);
        setRejoined(true);
        clearDraft();
      }
      setStep(null);
      router.refresh();
    } catch (e) {
      setStep(null);
      setError(friendlyError(e, "That didn't work. Nothing was taken; try again."));
    }
  }

  const goalProgress = isGoal ? (
    <>
      <div className="kv"><span className="display" style={{ fontSize: 22 }}>{fmt(BigInt(view.heldAmount))}</span><span className="sub">of {fmt(BigInt(view.targetAmount as string))}{ownMoney?.target && <span data-testid="goal-own-money"> ({view.creatorName}&apos;s goal: <CreatorMoney price={ownMoney.target} />)</span>}</span></div>
      <AmountBar held={BigInt(view.heldAmount)} target={BigInt(view.targetAmount as string)} />
      <div className="kv"><span className="sub">{view.joined} supporter{view.joined === 1 ? "" : "s"}</span><span className="sub">{open ? <>Ends {closes}</> : "Closed"}</span></div>
    </>
  ) : null;

  // The join didn't reach the creator (F_Failed): nothing is held, and the order still takes joins.
  if (open && !full && !isCreator && (joinFailed || (mine === "failed" && !rejoined))) {
    return (
      <PaymentFailed name={view.creatorName} handle={view.handle} amount={fmt(price)} pocketNow={joinFailed?.pocketNow == null ? null : fmt(joinFailed.pocketNow)}
        retryLabel={`Try again: hold ${fmt(price)}`} onRetry={() => { void handleJoin(); }} progress={step} error={error} testId="order-join-failed" />
    );
  }

  // Money still held in an order that has closed short: it is on its way back, not safe-and-waiting.
  const heldButClosed = (mine === "held" || mine === "joining") && !open && closed !== null && closed.facts.reason !== "filled";
  if (mine === "held" || mine === "joining" || mine === "paid" || mine === "refunded") {
    const kind = mine === "paid" ? "paid" : mine === "refunded" || heldButClosed ? "back" : "held";
    const s = AFTER[kind];
    const isBack = heldButClosed ? "is on its way back" : "is back";
    // Set aside but not yet reached the creator (she is away): it doesn't count until it lands.
    const onItsWay = mine === "joining";
    const title: ReactNode = kind === "paid" ? <>It filled!<br />Your order is on.</>
      : kind === "held" && onItsWay ? <>Almost in!<br />Your {fmt(yours)} is set aside.</>
      : kind === "held" && full ? <>{isGoal ? "It's reached!" : "It's full!"}<br />Your {fmt(yours)} is held.</>
      : kind === "held" ? <>You&apos;re in!<br />Your {fmt(yours)} is held.</>
      : closed?.facts.reason === "closed_early" ? <>{view.creatorName} closed it early, so your {fmt(yours)} {isBack}.</>
      : closed?.facts.reason === "filled" ? <>Your {fmt(yours)} couldn&apos;t<br />be taken, so it&apos;s back.</>
      : <>It didn&apos;t {isGoal ? "reach its goal" : "fill"},<br />so your {fmt(yours)} {isBack}.</>;
    const heldLine = onItsWay ? `${view.joined} of ${view.target} joined · yours joins if ${view.creatorName} opens Tsunagu within a day`
      : `${view.joined} of ${view.target} joined${onThread ? " · you're the red circle" : ""}`;
    return (
      <>
        <Scene {...s} back={backTo} seal={mine === "joining" || heldButClosed ? undefined : s.seal} />
        <main className="status-body">
          <div data-testid={`order-${kind === "paid" ? "paid" : kind === "back" ? "returned" : "held"}`}>
            {/* The stamp sits over the top right: the title leaves it room (QA area H). */}
            <h1 className={`display status-title${mine === "joining" || heldButClosed || !s.seal ? "" : " beside-seal"}`}>{title}</h1>
          </div>
          <div className="card thread-card" style={{ gap: 10 }}>
            <strong>{view.title}</strong>
            {goalProgress ?? <>
              <Thread joined={view.joined} target={view.target} ending={kind === "paid" ? "tied" : kind === "back" ? "cut" : undefined}
                {...(kind === "held" && onThread ? { you: place?.position } : {})} />
              <div className="kv" data-testid="order-held-line">
                <span>{kind === "paid" ? `${view.joined} of ${view.target} joined · ${view.status === "partial" ? "charged together; anyone not charged had their money returned" : "everyone was charged together"}`
                  : kind === "back" ? `${view.everHeld} of ${view.target} when it closed`
                  : heldLine}</span>
                {kind === "held" && <span className="sub">{full ? "Full" : `${Math.max(0, view.target - view.joined)} to go`}</span>}
              </div>
            </>}
            {kind === "held" && (full || view.status === "filled" || !isGoal) && <><hr className="rule" /><span className="sub">{full || view.status === "filled" ? `${view.creatorName} is confirming it now` : <>Closes {closes}</>}</span></>}
          </div>
          {mine === "joining" && kind === "held" && (
            <div className="info-row yuzu" data-testid="order-on-its-way">
              <p>Your money is set aside and on its way to {view.creatorName}. It counts as soon as {view.creatorName} is next on Tsunagu, within a day. {COMES_BACK}</p>
            </div>
          )}
          {kind === "held" && <p className="hint">{full
            ? `${isGoal ? "The goal is reached" : view.target === 2 ? "Both places are taken" : `All ${view.target} places are taken`}. When ${view.creatorName} confirms, everyone is charged together. ${COMES_BACK}`
            : `${isGoal ? "When the goal is reached" : `When ${view.target} people have joined`}, everyone is charged together. ${COMES_BACK}`}</p>}
          {kind === "paid" && delivery && view.kind === "group_order" && <DeliveryStep campaignId={view.id} delivery={delivery} creatorName={view.creatorName} title={view.title} />}
          {kind === "paid" && (
            <div className="breakdown">
              <div className="kv"><span>{view.title}</span><strong>1 × {fmt(yours)}</strong></div>
              <div className="kv"><span>Paid to</span><strong>{view.creatorName}</strong></div>
              <p className="sub" style={{ margin: 0 }}>{view.status === "partial" ? "You were charged together with everyone whose payment went through." : "Everyone was charged together."} {view.creatorName} has your payment.</p>
            </div>
          )}
          {kind === "back" && (
            <div className="info-row dashed">
              <span className="dot-icon matcha"><Svg svg={JOIN[7]} /></span>
              <p><strong className="display" style={{ fontWeight: 400, fontSize: 16 }}>{fmt(yours)} {heldButClosed ? "on its way back to your pocket" : "back in your pocket"}</strong><br />
                <span className="sub" data-testid="join-returns-by">{heldButClosed
                  ? <>You won&apos;t be charged. It comes back as soon as {view.creatorName} is next on Tsunagu, or when its hold ends {closed?.facts.returnsBy ? <>by <LocalTime iso={closed.facts.returnsBy} /> at the latest</> : "within a few days"}. {SHOWS_NEXT_OPEN} Nobody can take it.</>
                  : "You weren't charged. It shows there the next time you open your pocket."}</span></p>
            </div>
          )}
          <div className="status-actions">
            {kind === "held" && !full && view.status !== "filled" && <ShareButton name={view.creatorName} icon={HELD[3]} label="Share to fill it faster" wide />}
            {kind === "paid" && hasTreat && <Link href={`/${view.handle}/treat`} className="btn"><Svg svg={FILLED[2]} />Send a thank-you treat</Link>}
            <Link href={pageHref} className="btn second plain">Back to {view.creatorName}&apos;s page</Link>
          </div>
        </main>
      </>
    );
  }

  // Closed, and this person has nothing in it (F_Expired).
  if (!open && closed && view.kind !== "ask") {
    return <ClosedOrder data={closed} title={view.title} kind={view.kind} creatorName={view.creatorName} handle={view.handle}
      outsider={!isCreator} isCreator={isCreator} orderId={view.id} />;
  }

  const action = isCreator ? <p className="hint">This is your order. Manage it from your home.</p>
    // Its deadline passed while this page was open: the next load shows why it closed (F_Expired).
    : !open ? <div className="alert" role="status">This order has just closed. Reload to see how it ended.</div>
    // Every place is taken: nobody else can join, so there is nothing to press.
    : full ? <div className="info-row yuzu" data-testid="order-full"><p><strong>{isGoal ? "This goal is reached." : "This order is full."}</strong> {view.creatorName} is confirming it now, so it takes no more {isGoal ? "supporters" : "people"}. <Link href={pageHref}>See what else {view.creatorName} offers</Link></p></div>
    // Signing up from here comes back here (F-4): the sign-up's return path names this order.
    : !signedIn ? <Link href={`/start?next=${encodeURIComponent(back)}`} className="btn">Get a Tsunagu pocket to join</Link>
    : !hasPocket ? <SetUpPocket asButton back={back} label={isGoal ? `Set up my pocket to hold ${fmt(price)}` : `Set up my pocket to join for ${fmt(price)}`} />
    : <button type="button" className="btn" disabled={Boolean(step)} onClick={() => handleJoin()}><Svg svg={JOIN[9]} />{isGoal ? `Hold ${fmt(price)} for the goal` : `Hold ${fmt(price)} and join`}</button>;

  const howMoney = (
    <div className="how-list">
      <h2>What happens to your money</h2>
      <ol>
        <li><span className="dot-icon yuzu"><Svg svg={JOIN[5]} /></span><span><strong>Held now.</strong> Set aside, not sent to {view.creatorName}.</span></li>
        <li><span className="dot-icon matcha"><Svg svg={JOIN[6]} /></span><span><strong>{isGoal ? `${fmt(BigInt(view.targetAmount as string))} reached,` : `${view.target} people join,`}</strong> everyone is charged together.</span></li>
        <li><span className="dot-icon fuji"><Svg svg={JOIN[7]} /></span><span><strong>{isGoal ? "Not reached by the close?" : `Not ${view.target} by the close?`}</strong> {COMES_BACK.replace(/^If not, it/, "It")}</span></li>
      </ol>
    </div>
  );

  // The same summary every pay sheet shows (fan audit C-10): held now, paid to the organizer only if it happens.
  const payingFrom = open && !full && !isCreator && (
    <PayFooter payee={view.creatorName} amount={price} asset={view.assetId} feeBasisPoints={settings.platformFeeBasisPoints} held
      item={isGoal ? "Your share" : units > 1 ? `${units} × ${view.title}` : undefined} payingFrom={signedIn && hasPocket} />
  );

  const feedback = <>
    {step && <p className="hint" role="status" aria-live="polite">{step}</p>}
    {error && (isNoPocket(error) ? <SetUpPocket back={back} label="Set up my pocket" />
      : <div className="alert" role="alert">{error}{/Add money|Add RUSD/.test(error) && <> <Link href={view.assetId === "ckb" ? "/pocket/add" : "/pocket"}>{view.assetId === "ckb" ? "Add money" : "Add RUSD"}</Link></>}</div>)}
  </>;

  // A goal (F_Goal): a scene, the progress, and the share to hold.
  if (isGoal) {
    return (
      <>
        <Scene height={232} bg="var(--fuji-light)" pattern="/art/boardfgoal-bg.svg" art="/art/boardfgoal-1.svg" back={backTo} tate="目標" />
        <main className="status-body">
          <h1 className="display status-title" style={{ paddingRight: 0, fontSize: 22 }}>Help {view.creatorName}: {view.title}</h1>
          {view.description && <p className="status-sub">{view.description}</p>}
          <div className="card" style={{ gap: 8 }}>{goalProgress}</div>
          {howMoney}
          <span className="label">Your share</span>
          <div role="group" aria-label="Your share" className="amount-grid">
            {shares.map((a) => <button key={a.toString()} type="button" className="amount press" aria-pressed={share === a} onClick={() => setShare(a)}>{fmt(a)}<LocalPrice shannons={a} asset={view.assetId} /></button>)}
          </div>
          <JoinQuestions ask={{ ...joinAsk, maxPerJoiner: 1 }} left={1} quantity={1} setQuantity={() => undefined} option={option} setOption={setOption} contact={contact} setContact={setContact} />
          <HoldCovers creatorName={view.creatorName} closes={closes} record={record} />
          {feedback}
          <div className="status-actions">
            {payingFrom}
            {action}
            <p className="hint">{view.creatorName} is paid only if the goal is reached.</p>
          </div>
        </main>
      </>
    );
  }

  // A group order (V3Join): a sheet over the scene.
  return (
    // As the design draws it (V3Join): the sheet sits on the bottom edge at its own height and the
    // scene fills what is left above, so the Hold button is on screen on a phone.
    <div className="sheet-page fit-sheet nested" style={{ background: "var(--fuji-light)" }}>
      <div className="sheet-backdrop">
        <span className="scene-pattern" style={{ backgroundImage: "url(/art/boardv3join-bg.svg)", opacity: 0.55 }} />
        <img src="/art/boardv3join-1.svg" alt="" />
      </div>
      <section className="sheet" data-testid="join-sheet">
        <div className="sheet-avatar"><CreatorAvatar avatar={avatar} label={`${view.creatorName}'s picture`} /></div>
        <Link href={pageHref} aria-label={backTo.label} className="round-btn press sheet-close"><Svg svg={JOIN[2]} /></Link>
        <div className="sheet-title">
          <h1 className="display">{full ? <>{view.creatorName}&apos;s group order is full</> : <>Join {view.creatorName}&apos;s group order</>}</h1>
          <div className="sheet-chips">
            <span className={`pill ${view.joined > 0 ? "ok" : "wait"}`}>{view.joined > 0 && <Svg svg={JOIN[3]} />}{view.joined} of {view.target} joined</span>
            <span className="pill wait">{full ? "Full" : `${Math.max(0, view.target - view.joined)} more and it happens`}</span>
          </div>
          {/* The faces link up as people join, here too (visual audit P3 #33). */}
          {/* Empty places only repeat the "0 of 3" chip, so the thread shows once someone has joined (keeps Hold on screen). */}
          {view.joined > 0 && <div className="join-thread"><Thread joined={view.joined} target={view.target} /></div>}
        </div>
        {/* A long exact amount (a price fixed from her own money) drops under the title instead of squeezing it. */}
        <div className="item-row" style={{ flexWrap: "wrap" }}>
          <Svg svg={JOIN[4]} />
          <div className="grow" style={{ flexBasis: 150 }}><strong>{view.title}</strong><span className="sub">Closes {closes}</span></div>
          <span className="price" style={{ marginLeft: "auto" }}>{units} × {fmt(minShare)}<LocalPrice shannons={price} asset={view.assetId} /></span>
        </div>
        {ownMoney?.unit && <p className="hint" style={{ textAlign: "left", margin: 0 }} data-testid="order-own-money">{view.creatorName} set the price at <strong><CreatorMoney price={ownMoney.unit} /></strong>. It was fixed at {fmt(minShare)} when the order opened, because held money can&apos;t follow the exchange rate; that is what you hold.</p>}
        {view.description && <p className="hint" style={{ textAlign: "left" }}>{view.description}</p>}
        {!full && <JoinQuestions ask={joinAsk} left={left} quantity={units} setQuantity={setQuantity} option={option} setOption={setOption} contact={contact} setContact={setContact} />}
        {!full && howMoney}
        {payingFrom}
        {feedback}
        {action}
        {/* Under the button so it stays on screen on a phone; read before the pocket asks to pay. */}
        {!full && <HoldCovers creatorName={view.creatorName} closes={closes} record={record} />}
        {full
          ? <Link href={pageHref} className="btn second plain">See {view.creatorName}&apos;s page</Link>
          : <p className="hint" data-testid="join-total">Total {units} × {fmt(minShare)} = {fmt(price)}. {view.creatorName} is paid only if {view.target === 2 ? "both places are" : `all ${view.target} places are`} taken.</p>}
      </section>
    </div>
  );
}


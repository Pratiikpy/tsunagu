"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import type { ClosedFacts } from "@/lib/campaigns";
import { ICONS as EXPIRED } from "../../../_boards/F_Expired";
import { LocalTime } from "../../../_ui/LocalTime";
import { Scene } from "../../../_ui/Scene";
import { Svg } from "../../../_ui/Svg";

/** A way on from a closed order: another open order, a question, or the creator's page. */
export interface NextStep { key: string; href: string; title: string; sub: string; price: string | null; kind: "order" | "ask" | "page" }

export interface ClosedOrderData {
  facts: ClosedFacts;
  next: NextStep[];
}

type Props = {
  data: ClosedOrderData;
  title: string;
  kind: "group_order" | "goal";
  creatorName: string;
  handle: string;
  /** Someone who never had money in it (or whose join failed): nothing was ever taken from them. */
  outsider: boolean;
  /** The creator looking at their own closed order. */
  isCreator: boolean;
  orderId: string;
};

const ICON = { order: EXPIRED[2], ask: EXPIRED[3], page: EXPIRED[4] } as const;
const TONE = { order: "var(--yuzu-light)", ask: "var(--sakura-light)", page: "var(--matcha-light)" } as const;
const SEAL = {
  filled: { en: "Filled", ja: "成立" },
  unfilled: { en: "Expired", ja: "期限切れ" },
  closed_early: { en: "Closed", ja: "終了" },
} as const;

const subscribe = () => () => undefined;

/** The calendar in the scene shows the closing day in the viewer's own time zone (UTC before hydration). */
function CalendarDate({ iso }: { iso: string }) {
  const onClient = useSyncExternalStore(subscribe, () => true, () => false);
  const d = new Date(iso);
  const zone = onClient ? {} : { timeZone: "UTC" };
  const month = d.toLocaleString("en-GB", { month: "long", ...zone }).toUpperCase();
  const day = d.toLocaleString("en-GB", { day: "numeric", ...zone });
  return (
    <svg aria-hidden="true" className="scene-art" width={390} height={320} viewBox="0 0 390 320">
      <g transform="translate(-19.5 40) scale(1.1)"><g transform="translate(28 54) scale(0.82)">
        <text x="35" y="17" textAnchor="middle" fontWeight="900" fontSize="10" fill="#FFFFFF" style={{ fontFamily: "var(--font-body)" }}>{month}</text>
        <text x="35" y="62" textAnchor="middle" fontSize="32" fill="#2E2430" style={{ fontFamily: "var(--font-display)" }}>{day}</text>
      </g></g>
    </svg>
  );
}

/**
 * A group order or goal that no longer takes joins (design board F_Expired): why it closed, when,
 * and where to go next, from the order's own record. It never claims money moved that didn't.
 */
export function ClosedOrder({ data, title, kind, creatorName, handle, outsider, isCreator, orderId }: Props) {
  const { facts } = data;
  const thing = kind === "goal" ? "goal" : "group order";
  // Giving held money back needs the creator's pocket to sign it; until then it waits, and it is
  // goes back without them only once each hold's lock time runs out (ADR-202). Never "went back" before it did.
  const back = facts.returning
    ? <>goes back as soon as {creatorName} is next on Tsunagu, or when its hold ends {facts.returnsBy ? <>by <LocalTime iso={facts.returnsBy} /> at the latest</> : "within a few days"}. Nobody has to ask for a refund, and nobody can take it</>
    : <>went back</>;
  const why = facts.reason === "filled"
    ? (kind === "goal" ? "It reached its goal" : "It filled")
    : facts.reason === "closed_early" ? `${creatorName} closed it early` : (kind === "goal" ? "It didn't reach its goal" : "It didn't fill");
  const note = facts.reason === "filled"
    ? <>Joined before it closed? {why}, so everyone in it was charged together.</>
    : <>Joined before it closed? {why}, so everyone&apos;s money {back}.</>;
  return (
    <>
      <Scene height={320} bg="#EFE8E1" patternArt="/art/f_expired-1.svg" art="/art/f_expired-2.svg"
        back={{ href: `/${handle}`, label: `Back to ${creatorName}'s page` }} tate="締切" seal={SEAL[facts.reason]}>
        <CalendarDate iso={facts.closedAt} />
      </Scene>
      <main className="status-body" data-testid="order-closed" data-reason={facts.reason}>
        <h1 className="display status-title beside-seal" style={{ fontSize: 22.5, lineHeight: 1.3 }}>This {thing}<br />has closed</h1>
        <div className="item-row">
          <Svg svg={EXPIRED[1]} />
          <div className="grow">
            <strong>{title}</strong>
            <span className="sub">{facts.reason === "closed_early" ? `Closed early by ${creatorName}, ` : facts.reason === "filled" ? "Filled and closed " : "Closed "}<LocalTime iso={facts.closedAt} />.{outsider ? " Nothing was taken from you." : ""}</span>
          </div>
        </div>
        {/* What happened to joiners' money, right under the order it is about (fan audit C-27). */}
        <div className="info-row fuji closed-note">
          <Svg svg={EXPIRED[5]} /><p>{note}</p>
        </div>
        {isCreator ? (
          <Link href={`/home/orders/${orderId}`} className="btn">Open it in your home</Link>
        ) : (
          <>
            <h2 className="next-title">What you can do</h2>
            <nav aria-label="What you can do" className="next-steps">
              {data.next.map((s) => (
                <Link key={s.key} href={s.href} className="next-step press">
                  <span className="tile" style={{ background: TONE[s.kind] }}><Svg svg={ICON[s.kind]} /></span>
                  <span className="grow"><strong>{s.title}</strong><span className="sub">{s.sub}</span></span>
                  {s.price && <span className="display price">{s.price}</span>}
                </Link>
              ))}
            </nav>
          </>
        )}
      </main>
    </>
  );
}

import Link from "next/link";
import { formatAmount, formatTotals, sumByAsset } from "@tsunagu/core";
import { purposeLabel } from "@/lib/purposes";
import { pocketSettings, rp } from "@/lib/server";
import { goesBackSoon, holdsToKeep, waitingFor, type AlreadyRead, type HoldToKeep, type WaitingPayment } from "@/lib/waiting";
import { ICONS as EXPIRING } from "../_boards/C_Expiring";
import { ICONS as MONEY } from "../_boards/V3Money";
import { AcceptNow } from "../money/waiting/AcceptNow";
import { durationText, percentLeft } from "../money/waiting/time";
import { RoundFace } from "./SupporterFace";
import { Svg } from "./Svg";

const CLOCK = EXPIRING[0];

function listNames(names: string[]): string {
  const unique = [...new Set(names)];
  if (unique.length <= 1) return unique[0] ?? "the sender";
  return `${unique.slice(0, -1).join(", ")} and ${unique.at(-1)}`;
}

function thing(purpose: string): string {
  const t = purposeLabel(purpose).toLowerCase();
  return `${/^[aeiou]/.test(t) ? "an" : "a"} ${t}`;
}

/**
 * Money that waits for the creator, on Home and Money. When some of it goes back soon, the
 * going-back-soon alert (design board C_Expiring) with the action that keeps each: accept the
 * waiting payments in one touch, answer the question, confirm the full order. Otherwise a quiet
 * card that leads to the accept screen (C_Accept), unless the screen has its own (onlyGoingBackSoon).
 * Nothing at all when nothing waits.
 */
export async function WaitingAlert({ userId, read, onlyGoingBackSoon = false }: { userId: string; read?: AlreadyRead; onlyGoingBackSoon?: boolean }) {
  const now = Date.now();
  const [waiting, holds] = await Promise.all([waitingFor(userId, { reconcile: false }), holdsToKeep(userId, now, read)]);
  const soon = waiting.filter((w) => goesBackSoon(w, now));
  if (soon.length === 0 && holds.length === 0) {
    // A screen with its own waiting card (Money, V3Money) shows only the going-back-soon alert.
    if (waiting.length === 0 || onlyGoingBackSoon) return null;
    const total = formatTotals(sumByAsset(waiting.map((w) => ({ assetId: w.assetId, amount: BigInt(w.amount) }))));
    // The deadline is the hub's own (never guessed); without one, say only that it goes back.
    const deadlines = waiting.map((w) => (w.returnsAt ? Date.parse(w.returnsAt) : NaN)).filter(Number.isFinite);
    const first = deadlines.length ? Math.min(...deadlines) : null;
    const when = first === null ? "before it goes back" : `within ${durationText(Math.max(0, first - now))}`;
    return (
      <section aria-label="Waiting for you" className="card waiting-card" data-testid="money-waiting">
        <div className="waiting-card-head">
          <span className="tile" style={{ background: "var(--yuzu)" }}><Svg svg={MONEY[0]} /></span>
          <p data-testid="waiting-deadline"><strong>{waiting.length} {waiting.length === 1 ? "payment is" : "payments are"} waiting for you.</strong> {first === null
            ? <>Accept {waiting.length === 1 ? "it" : "them"} before {waiting.length === 1 ? "it goes" : "they go"} back.</>
            : <>Accept {waiting.length === 1 ? "it" : "the first"} {when}, or it goes back to the sender by itself.</>}</p>
        </div>
        <Link href="/money/waiting" className="btn" style={{ height: 52 }} data-testid="see-waiting">Accept {total}</Link>
      </section>
    );
  }
  return <ExpiringAlert soon={soon} holds={holds} now={now} />;
}

function ExpiringAlert({ soon, holds, now }: { soon: WaitingPayment[]; holds: HoldToKeep[]; now: number }) {
  const first = Math.min(...soon.map((w) => Date.parse(w.returnsAt as string)), ...holds.map((h) => Date.parse(h.deadline)));
  const count = soon.length + holds.length;
  const noun = soon.length ? "payment" : "held payment";
  const heading = `${count} ${noun}${count === 1 ? " goes" : "s go"} back in ${durationText(Math.max(0, first - now))}`;
  const total = formatTotals(sumByAsset(soon.map((w) => ({ assetId: w.assetId, amount: BigInt(w.amount) }))));
  return (
    <section aria-labelledby="expiring-title" className="expiring" data-testid="expiring">
      <div className="expiring-head">
        <span className="expiring-icon"><Svg svg={CLOCK} /></span>
        <h2 id="expiring-title" className="display">{heading}</h2>
      </div>
      <ul className="expiring-list">
        {soon.map((w) => {
          const left = Date.parse(w.returnsAt as string) - now;
          return (
            <li key={w.id} data-testid="expiring-item">
              <RoundFace name={w.from} size={32} />
              <span className="grow">
                <span className="kv"><strong>{w.from} · {thing(w.purpose)}</strong><span className="display">{formatAmount(BigInt(w.amount), w.assetId)}</span></span>
                <span className="time-bar urgent" role="img" aria-label={`${durationText(Math.max(0, left))} left before it goes back`}><span style={{ width: `${percentLeft(w.since, w.returnsAt as string, now)}%` }} /></span>
              </span>
            </li>
          );
        })}
        {holds.map((h) => (
          <li key={h.key} data-testid="expiring-hold">
            <span className="grow">
              <span className="kv"><strong>{h.title} · {formatAmount(BigInt(h.amount), h.assetId)} held</strong></span>
              <span className="sub">Goes back in {durationText(Math.max(0, Date.parse(h.deadline) - now))} unless you act</span>
            </span>
            <Link href={h.href} className="expiring-act press">{h.action}</Link>
          </li>
        ))}
      </ul>
      {soon.length > 0 && <AcceptNow ids={soon.map((w) => w.id)} label={`Accept ${total} now`} settings={pocketSettings} rpId={rp.id} />}
      <p className="expiring-foot">{soon.length
        ? `If you don't, ${soon.length === 1 ? "it goes" : "they go"} back to ${listNames(soon.map((w) => w.from))} by ${soon.length === 1 ? "itself" : "themselves"}.`
        : "If you don't, the money goes back to whoever paid, by itself."}</p>
    </section>
  );
}

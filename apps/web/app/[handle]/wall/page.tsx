import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatAmount, formatTotals, supporterLevel } from "@tsunagu/core";
import { ICONS as WALL } from "../../_boards/V3Wall";
import { CreatorAvatar } from "../../_ui/CreatorAvatar";
import { Svg } from "../../_ui/Svg";
import { mascotFor } from "../../_ui/SupporterFace";
import { findCreator, publicSupporters, WALL_PAGE, wallPage, wallTeaser } from "../data";
import { currentUser } from "@/lib/server";
import { listBlocks } from "@/lib/blocks";
import { ReplyBox } from "./ReplyBox";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ before?: string }> };

const PURPOSE: Record<string, string> = { tip: "Treat", ask: "Question", shop_item: "Shop", unlock: "Unlock", membership: "Club", chapter: "Chapter", invoice: "Invoice" };
const TOP_SUPPORTERS = 3;

function ago(at: Date, now: Date): string {
  const min = Math.max(0, Math.round((now.getTime() - at.getTime()) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.round(min / 60)}h ago`;
  return `${Math.round(min / (24 * 60))}d ago`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await findCreator((await params).handle);
  return { title: c ? `${c.name}'s thank-you wall` : "Not found" };
}

/** The thank-you wall (design board V3Wall): every public note left with a paid payment. */
export default async function WallPage({ params, searchParams }: Props) {
  const c = await findCreator((await params).handle);
  if (!c) notFound();
  const raw = (await searchParams).before;
  const before = raw && !Number.isNaN(Date.parse(raw)) ? new Date(raw) : null;
  const [entries, { total }, supporters, viewer, tipJars] = await Promise.all([wallPage(c.id, before), wallTeaser(c.id), publicSupporters(c.id), currentUser(), listBlocks(c.id, { liveOnly: true })]);
  // A treat needs a tip jar on the page; without one, the wall points to the page instead of a dead end.
  const canTreat = tipJars.length > 0;
  const isOwner = viewer?.id === c.id;
  const levelOf = new Map(supporters.map((s) => [s.payerId, supporterLevel(s.total)]));
  const top = supporters.slice(0, TOP_SUPPORTERS);
  const now = new Date();
  const last = entries.at(-1);
  return (
    <div className={`phone theme-${c.theme}`}>
      <header className="wall-scene">
        <img src="/art/boardv3wall-1.svg" alt="" />
        <Svg svg={WALL[0]} />
        <Link href={`/${c.handle}`} aria-label={`Back to ${c.name}'s page`} className="round-btn press top-left"><Svg svg={WALL[1]} /></Link>
        <div className="wall-title">
          <CreatorAvatar avatar={c.avatar} label={`${c.name}'s picture`} size="small" />
          <div><h1 className="display">Thank-you wall</h1><span>tsunagu/{c.handle} · {total} {total === 1 ? "note" : "notes"}</span></div>
        </div>
        <span lang="ja" aria-hidden="true" className="tate-tag display">感謝</span>
      </header>
      <main className="page-blocks">
        {top.length > 0 && !before && (
          <section aria-labelledby="top-title" className="card" data-testid="top-supporters" style={{ gap: 8 }}>
            <div className="kv">
              <h2 id="top-title" className="label" style={{ margin: 0 }}>Top supporters</h2>
              {isOwner && <Link href="/home/supporters" className="see-all" data-testid="see-supporters">See all supporters</Link>}
            </div>
            <ol className="top-supporters">
              {top.map((s, i) => {
                const level = supporterLevel(s.total);
                return (
                  // Keyed by place, not by account: the page sends its keys, and account ids are never public.
                  <li key={i}>
                    <span className="rank display" aria-hidden="true">{i + 1}</span>
                    <Svg svg={mascotFor(s.name)} />
                    <span className="grow"><strong>{s.name}</strong><span className="sub">{s.notes} {s.notes === 1 ? "note" : "notes"} · {formatTotals(s.totals)}</span></span>
                    <span className={`level level-${level.key}`}><span lang="ja" aria-hidden="true">{level.jp}</span>{level.name}</span>
                  </li>
                );
              })}
            </ol>
          </section>
        )}
        {entries.length === 0 ? (
          <p className="lead" style={{ color: "var(--sub)", textAlign: "center", padding: "24px 0" }}>
            {before ? "That's every note." : canTreat ? `No notes yet. Send ${c.name} a treat and yours will be the first.` : `No notes yet. Notes left with payments on ${c.name}'s page show here.`}
          </p>
        ) : (
          <ul aria-label="Supporter notes" className="wall-list">
            {entries.map((e) => {
              const level = e.payerId ? levelOf.get(e.payerId) : undefined;
              return (
              <li key={e.id}>
                <Svg svg={mascotFor(e.from)} />
                <div className="bubble">
                  <div className="bubble-head">
                    <strong>{e.from}</strong>
                    {level && <span className={`level level-${level.key}`}>{level.name}</span>}
                    <span className="sub">{PURPOSE[e.purpose] ?? "Payment"} · <time dateTime={e.at.toISOString()}>{ago(e.at, now)}</time></span>
                    <span className="grow" />
                    <span className="display" style={{ fontSize: 13 }}>{formatAmount(e.paid, e.asset)}</span>
                    <span className="pill ok" style={{ fontSize: 11 }}>Paid</span>
                  </div>
                  <p>&ldquo;{e.body}&rdquo;</p>
                  {e.reply && <p className="wall-reply" data-testid="wall-reply"><span className="who">{c.name} replied</span>{e.reply}</p>}
                  {isOwner && <ReplyBox id={e.id} from={e.from} reply={e.reply} />}
                </div>
              </li>
              );
            })}
          </ul>
        )}
        {entries.length === WALL_PAGE && last && (
          <Link href={`/${c.handle}/wall?before=${encodeURIComponent(last.at.toISOString())}`} className="btn second">Older notes</Link>
        )}
        {canTreat && <Link href={`/${c.handle}/treat`} className="btn" style={{ marginTop: 8 }}><Svg svg={WALL[9]} />Send {c.name} a treat</Link>}
        <Link href={`/${c.handle}`} className={canTreat ? "btn second plain" : "btn"} style={canTreat ? undefined : { marginTop: 8 }}><Svg svg={WALL[10]} />{canTreat ? "Back to" : "See"} {c.name}&apos;s page</Link>
      </main>
    </div>
  );
}

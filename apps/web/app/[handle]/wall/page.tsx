import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatCkb } from "@tsunagu/core";
import { ICONS as WALL } from "../../_boards/V3Wall";
import { plainArt, Svg } from "../../_ui/Svg";
import { findCreator, WALL_PAGE, wallPage, wallTeaser } from "../data";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ before?: string }> };

/** Supporter avatars from the board, picked by name so a supporter keeps the same one. */
const MASCOTS = [WALL[4], WALL[6], WALL[7], WALL[8]].map(plainArt);
const PURPOSE: Record<string, string> = { tip: "Treat" };

function mascotFor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MASCOTS[h % MASCOTS.length] as string;
}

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
  const [entries, { total }] = await Promise.all([wallPage(c.id, before), wallTeaser(c.id)]);
  const now = new Date();
  const last = entries.at(-1);
  return (
    <div className={`phone theme-${c.theme}`}>
      <header className="wall-scene">
        <img src="/art/boardv3wall-1.svg" alt="" />
        <Svg svg={WALL[0]} />
        <Link href={`/${c.handle}`} aria-label={`Back to ${c.name}'s page`} className="round-btn press top-left"><Svg svg={WALL[1]} /></Link>
        <div className="wall-title">
          <div className="avatar small"><Svg svg={plainArt(WALL[2])} label={`${c.name}'s avatar`} /></div>
          <div><h1 className="display">Thank-you wall</h1><span>tsunagu/{c.handle} · {total} {total === 1 ? "note" : "notes"}</span></div>
        </div>
        <span lang="ja" aria-hidden="true" className="tate-tag display">感謝</span>
      </header>
      <main className="page-blocks">
        {entries.length === 0 ? (
          <p className="lead" style={{ color: "var(--sub)", textAlign: "center", padding: "24px 0" }}>
            {before ? "That's every note." : `No notes yet. Send ${c.name} a treat and yours will be the first.`}
          </p>
        ) : (
          <ul aria-label="Supporter notes" className="wall-list">
            {entries.map((e) => (
              <li key={e.id}>
                <Svg svg={mascotFor(e.from)} />
                <div className="bubble">
                  <div className="bubble-head">
                    <strong>{e.from}</strong>
                    <span className="sub">{PURPOSE[e.purpose] ?? "Payment"} · <time dateTime={e.at.toISOString()}>{ago(e.at, now)}</time></span>
                    <span className="grow" />
                    <span className="display" style={{ fontSize: 13 }}>{formatCkb(e.paid)} CKB</span>
                    <span className="pill ok" style={{ fontSize: 11 }}>Paid</span>
                  </div>
                  <p>&ldquo;{e.body}&rdquo;</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {entries.length === WALL_PAGE && last && (
          <Link href={`/${c.handle}/wall?before=${encodeURIComponent(last.at.toISOString())}`} className="btn second">Older notes</Link>
        )}
        <Link href={`/${c.handle}/treat`} className="btn" style={{ marginTop: 8 }}><Svg svg={WALL[9]} />Send {c.name} a treat</Link>
        <Link href={`/${c.handle}`} className="btn second plain"><Svg svg={WALL[10]} />Back to {c.name}&apos;s page</Link>
      </main>
    </div>
  );
}

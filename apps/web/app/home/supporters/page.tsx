import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatAmount, formatCkb, formatTotals, SUPPORTER_LEVELS } from "@tsunagu/core";
import { currentUser } from "@/lib/server";
import { creatorSupporters } from "@/lib/supporters";
import { purposeLabel } from "@/lib/purposes";
import { ICONS as SUPPORTERS } from "../../_boards/C_Supporters";
import { CreatorNav } from "../../_ui/CreatorNav";
import { EditHeader } from "../../_ui/Scene";
import { RoundFace } from "../../_ui/SupporterFace";
import { Svg } from "../../_ui/Svg";
import { wallPage } from "../../[handle]/data";

export const metadata: Metadata = { title: "Supporters" };

const HEART = SUPPORTERS[13];
const NOTE = SUPPORTERS[14];
/** The top of the list, as the board's podium card. */
const TOP = 3;
/** Faces in the "new this month" row before "+N". */
const NEW_FACES = 9;
/** Rows per page of everyone else. */
const PAGE = 30;
const LEVEL_TONE: Record<string, string> = { patron: "var(--sakura)", champion: "var(--yuzu)", regular: "var(--matcha-light)", friend: "var(--white)" };
const RANK_TONE = ["var(--yuzu)", "var(--white)", "var(--white)"];

type Props = { searchParams: Promise<{ page?: string }> };

/**
 * Everyone who supports this creator (design board C_Supporters): totals per asset (RUSD is never
 * added to CKB), the level the thank-you wall shows each of them at, who is new, and club members.
 */
export default async function SupportersPage({ searchParams }: Props) {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  if (!user.handle) redirect("/start");
  const raw = Number.parseInt((await searchParams).page ?? "1", 10);
  const page = Number.isFinite(raw) && raw > 0 ? raw : 1;
  const [{ supporters, newThisMonth, members }, [latest]] = await Promise.all([creatorSupporters(user.id), wallPage(user.id, null)]);
  const top = supporters.slice(0, TOP);
  const rest = supporters.slice(TOP);
  const pages = Math.max(1, Math.ceil(rest.length / PAGE));
  const shown = rest.slice((page - 1) * PAGE, page * PAGE);
  const onWall = supporters.filter((s) => s.wallLevel !== null);
  const levels = SUPPORTER_LEVELS.map((l) => ({ ...l, people: onWall.filter((s) => s.wallLevel?.key === l.key).length }));
  const newFaces = newThisMonth.slice(0, NEW_FACES);
  return (
    <div className="phone wide">
      <EditHeader art="/art/c_supporters-1.svg" bg="var(--sakura-light)" back={{ href: "/home", label: "Back home" }} title="Supporters" jp="なかまたち" />
      <main className="pocket-body supporters" style={{ borderTop: 0 }} data-testid="supporters">
        <div className="stat-tiles">
          <div className="stat-tile"><span className="display" data-testid="supporter-count">{supporters.length}</span><span>{supporters.length === 1 ? "supporter" : "supporters"}</span></div>
          <div className="stat-tile" style={{ background: "var(--yuzu-light)" }}><span className="display" data-testid="new-count">{newThisMonth.length}</span><span>new this month</span></div>
          <div className="stat-tile" style={{ background: "var(--fuji-light)" }}><span className="display">{members}</span><span>{members === 1 ? "member" : "members"}</span></div>
        </div>

        {supporters.length === 0 ? (
          <div className="card" data-testid="no-supporters" style={{ gap: 6 }}>
            <strong>No supporters yet</strong>
            <span className="sub">Everyone who pays you for a treat, an unlock, a club, an order or a question shows here, with what they gave.</span>
            <Link href={`/${user.handle}`} className="btn second plain">Share your page</Link>
          </div>
        ) : (
          <section aria-labelledby="su-top" className="card podium">
            <h2 id="su-top">Top supporters</h2>
            <ol>
              {top.map((s, i) => (
                <li key={s.payerId} data-testid="top-supporter">
                  <span className="rank display" style={{ background: RANK_TONE[i] }}>{i + 1}</span>
                  <RoundFace name={s.name} />
                  <span className="grow"><strong>{s.name}</strong><span className="sub">{formatTotals(s.totals)} all time</span></span>
                  {s.wallLevel ? <span className={`level level-${s.wallLevel.key}`}><span lang="ja" aria-hidden="true">{s.wallLevel.jp}</span>{s.wallLevel.name}</span>
                    : <span className="level off-wall">Not on wall</span>}
                </li>
              ))}
            </ol>
          </section>
        )}

        {newThisMonth.length > 0 && (
          <section aria-labelledby="su-new" className="su-section">
            <h2 id="su-new">New this month</h2>
            <div className="face-row">
              <span className="faces" role="img" aria-label={`${newThisMonth.length} new ${newThisMonth.length === 1 ? "supporter" : "supporters"} this month: ${newThisMonth.map((s) => s.name).join(", ")}`}>
                {newFaces.map((s) => <span key={s.payerId}><RoundFace name={s.name} size={32} /></span>)}
              </span>
              <span className="face-count">{newThisMonth.length > NEW_FACES ? `+${newThisMonth.length - NEW_FACES} more` : `+${newThisMonth.length} this month`}</span>
            </div>
          </section>
        )}

        <section aria-labelledby="su-lv" className="su-section">
          <h2 id="su-lv">Levels on your thank-you wall</h2>
          <div className="level-tiles">
            {levels.map((l) => (
              <div key={l.key} className="level-tile" style={{ background: LEVEL_TONE[l.key] }} data-testid={`level-${l.key}`}>
                <span className="display">{l.name} <span lang="ja">{l.jp}</span></span>
                <span className="min">{l.min > 0n ? `${formatCkb(l.min)} CKB+` : "Any"}</span>
                <span>{l.people} {l.people === 1 ? "person" : "people"}</span>
              </div>
            ))}
          </div>
          <span className="sub">A level counts only payments left with a public note, so the wall never shows private ones. RUSD counts at its rate when paid.</span>
        </section>

        {latest && (
          <div className="note-row" style={{ background: "var(--yuzu-light)", alignItems: "flex-start" }} data-testid="latest-note">
            <Svg svg={HEART} />
            <p>Latest message: <strong>&ldquo;{latest.body}&rdquo;</strong> from {latest.from}, with a {formatAmount(latest.paid, latest.asset)} {purposeLabel(latest.purpose).toLowerCase()}.</p>
          </div>
        )}

        {rest.length > 0 && (
          <section aria-labelledby="su-all" className="activity">
            <h2 id="su-all">Everyone else</h2>
            <ol className="supporter-list" start={TOP + 1 + (page - 1) * PAGE}>
              {shown.map((s) => (
                <li key={s.payerId} data-testid="supporter-row">
                  <RoundFace name={s.name} size={30} />
                  <span className="grow"><span className="row-title">{s.name}</span><span className="sub">{formatTotals(s.totals)} · {s.payments} {s.payments === 1 ? "payment" : "payments"}</span></span>
                  {s.wallLevel ? <span className={`level level-${s.wallLevel.key}`}>{s.wallLevel.name}</span> : <span className="level off-wall">Not on wall</span>}
                </li>
              ))}
            </ol>
            {pages > 1 && (
              <nav aria-label="More supporters" className="pager">
                {page > 1 ? <Link href={`/home/supporters?page=${page - 1}`} className="see-all">Previous</Link> : <span />}
                <span className="sub">Page {page} of {pages}</span>
                {page < pages ? <Link href={`/home/supporters?page=${page + 1}`} className="see-all">Next</Link> : <span />}
              </nav>
            )}
          </section>
        )}

        <Link href={`/${user.handle}/wall`} className="btn su-wall"><Svg svg={NOTE} />Open your thank-you wall</Link>
      </main>
      <CreatorNav current="home" handle={user.handle} />
    </div>
  );
}

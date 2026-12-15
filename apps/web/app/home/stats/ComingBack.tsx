import type { ReactNode } from "react";
import { percent, type SupporterRetention } from "@tsunagu/core";
import { zoneName } from "../zone-name";

type Props = { retention: SupporterRetention; zone: string };

/** From this many supporters the month-by-month table reads as a pattern; below it, a sentence says it (visual audit P2 #24). */
const TABLE_FROM_PEOPLE = 5;

/** "Oct" for "2026-10", with the year when it is not this one's ("Dec 25"). */
function monthLabel(key: string, thisYear: number): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  const name = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(Date.UTC(y, m - 1, 1));
  return y === thisYear ? name : `${name} ${String(y).slice(2)}`;
}

/**
 * Who comes back (PLAN 10.3): returning supporters, the repeat rate and a monthly cohort table, all
 * from paid support in her saved zone (`supporterRetention` in @tsunagu/core). People, not money:
 * a fan who paid in CKB and RUSD is one person.
 */
export function ComingBack({ retention, zone }: Props) {
  const { people, returning, repeatRate, cohorts, columns } = retention;
  const thisYear = Number(cohorts.at(-1)?.month.slice(0, 4));
  const offsets = Array.from({ length: columns }, (_, k) => k + 1);
  const zoneNote = zone === "UTC" ? "Days and months are counted in UTC; set your time zone in Settings." : `Days and months are counted in your time zone, ${zoneName(zone)}.`;

  return (
    <section className="card coming-back" aria-labelledby="coming-back" data-testid="stats-coming-back">
      <div className="coming-back-head">
        <h2 id="coming-back" className="label" style={{ margin: 0 }}>Who comes back</h2>
        <span lang="ja" className="coming-back-jp" aria-hidden="true">また来てね</span>
      </div>

      {people === 0 ? (
        <div className="coming-back-empty" data-testid="stats-coming-back-empty">
          <p className="sub" style={{ margin: 0 }}>
            Nobody has paid you yet. Once they do, this shows who comes back: anyone who pays you on a second day counts as returning.
          </p>
        </div>
      ) : (
        <>
          <div className="coming-back-figures">
            <div data-testid="stats-returning">
              <strong className="display">{returning}</strong>
              <span className="sub">returning {returning === 1 ? "supporter" : "supporters"} of {people} {people === 1 ? "person" : "people"}</span>
            </div>
            <div data-testid="stats-repeat-rate">
              <strong className="display">{percent(repeatRate)}</strong>
              <span className="sub">repeat rate: paid you on two or more days</span>
            </div>
          </div>

          {people < TABLE_FROM_PEOPLE && (
            <p className="lead coming-back-line" style={{ margin: 0 }} data-testid="stats-coming-back-line">
              {people === 1 ? "1 person has" : `${people} people have`} supported you so far{returning > 0 ? `, and ${returning === people ? (people === 1 ? "they came" : "all of them came") : `${returning} came`} back on another day` : ""}.
              {" "}Month by month shows once {TABLE_FROM_PEOPLE} people have.
            </p>
          )}
          <Cohorts show={people >= TABLE_FROM_PEOPLE}>
          <div className="cohort-wrap">
            <table className="cohort-table" data-testid="stats-cohorts">
              <caption className="sub">Each row: the month people first paid you, how many, and how many of them paid again 1 to {columns} months later</caption>
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">People</th>
                  {offsets.map((k) => <th key={k} scope="col"><abbr title={`${k} ${k === 1 ? "month" : "months"} later`}>+{k}</abbr></th>)}
                  <th scope="col">Again</th>
                </tr>
              </thead>
              <tbody>
                {cohorts.map((c) => (
                  <tr key={c.month} data-month={c.month}>
                    <th scope="row">{monthLabel(c.month, thisYear)}</th>
                    <td>{c.people}</td>
                    {c.again.map((n, k) => (
                      n === null
                        ? <td key={k} className="cohort-future"><span aria-label="not yet">·</span></td>
                        : c.people === 0
                          ? <td key={k} className="cohort-none">–</td>
                          : <td key={k} className="cohort-cell" style={{ ["--share" as string]: n / c.people }}>{n}</td>
                    ))}
                    <td className="cohort-any">{c.people > 0 ? `${c.anyLater} · ${percent(c.anyLater / c.people)}` : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </Cohorts>
          {returning === 0 && people >= TABLE_FROM_PEOPLE && <p className="sub" style={{ margin: 0 }}>No one has paid you on a second day yet.</p>}
        </>
      )}
      <span className="sub">Counted from paid support only: money that went back is left out, and so are split shares, settle-ups and your own payments. {zoneNote}</span>
    </section>
  );
}

/** The month-by-month table: open from enough supporters, behind a quiet disclosure before that. */
function Cohorts({ show, children }: { show: boolean; children: ReactNode }) {
  if (show) return <>{children}</>;
  return <details className="cohort-more"><summary>See month by month</summary>{children}</details>;
}

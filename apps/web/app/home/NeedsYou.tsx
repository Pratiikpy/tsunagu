import Link from "next/link";
import { formatAmount } from "@tsunagu/core";
import type { NeedsYouRow } from "@/lib/needs-you";
import { LocalTime } from "../_ui/LocalTime";

/**
 * What only she can do, at the top of Home on every screen size (creator audit P1-6): each row
 * carries its action ("Confirm", "Deliver", "Send"), so a full order is never one click from
 * refunding itself while the desktop shows only the builder.
 */
export function NeedsYou({ rows }: { rows: readonly NeedsYouRow[] }) {
  if (rows.length === 0) return null;
  return (
    <section className="needs-you" aria-labelledby="needs-you-title" data-testid="needs-you">
      <h2 id="needs-you-title" className="needs-you-title">{rows.length === 1 ? "1 thing needs you" : `${rows.length} things need you`}</h2>
      <ol>
        {rows.map((r) => (
          <li key={r.key} data-testid="needs-you-row" data-key={r.key}>
            <span className="grow">
              <strong>{r.title}</strong>
              <span className="sub">
                {r.detail}
                {r.amount !== null && <> · {formatAmount(BigInt(r.amount), r.assetId)}</>}
                {r.deadline && <> · by <LocalTime iso={r.deadline} style="date" /></>}
              </span>
            </span>
            <Link href={r.href} className="btn needs-you-act press" data-testid={r.key.startsWith("ask-") ? "home-question" : r.key.startsWith("order-") ? "needs-confirm" : "needs-send"}>{r.action}</Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

import { formatAmount, type AssetId } from "@tsunagu/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { invoicesFor } from "@/lib/invoices";
import { currentUser } from "@/lib/server";
import { CreatorNav } from "../../_ui/CreatorNav";
import { LocalTime } from "../../_ui/LocalTime";

export const metadata: Metadata = { title: "Invoices" };

const STAMP = { open: "Open", paying: "Paying", paid: "Paid", overdue: "Overdue", void: "Cancelled" } as const;

/** Invoices (C_Invoices): what is still owed, what came in this month, and every bill. */
export default async function InvoicesPage() {
  const user = await currentUser();
  if (!user) redirect("/signin");
  if (!user.handle) redirect("/start");
  const all = await invoicesFor(user.id);
  const open = all.filter((i) => i.state === "open" || i.state === "paying" || i.state === "overdue");
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const paidThisMonth = all.filter((i) => i.state === "paid" && i.paidAt && Date.parse(i.paidAt) >= monthStart.getTime());
  // Totals kept apart per asset: RUSD is never added to CKB. An empty list reads as 0 CKB.
  const sum = (xs: typeof all): string => {
    const per = new Map<AssetId, bigint>();
    for (const i of xs) per.set(i.assetId, (per.get(i.assetId) ?? 0n) + BigInt(i.total));
    return per.size === 0 ? formatAmount(0n, "ckb") : [...per].map(([a, v]) => formatAmount(v, a)).join(" · ");
  };
  return (
    <div className="phone wide">
      <main className="pocket-body" style={{ gap: 14 }}>
        <Link href="/home" className="see-all">← My page</Link>
        <h1 className="display" style={{ margin: 0, fontSize: 24 }}>Invoices <span lang="ja" className="sub" style={{ fontSize: 14 }}>せいきゅうしょ</span></h1>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div className="card" style={{ gap: 2 }}><span className="sub">Open</span><strong className="display" data-testid="invoices-open">{sum(open)}</strong><span className="sub">{open.length} invoice{open.length === 1 ? "" : "s"}</span></div>
          <div className="card" style={{ gap: 2 }}><span className="sub">Paid this month</span><strong className="display" data-testid="invoices-paid">{sum(paidThisMonth)}</strong><span className="sub">{paidThisMonth.length} invoice{paidThisMonth.length === 1 ? "" : "s"}</span></div>
        </div>
        {all.length === 0 && <p className="hint">Bill a client or a brand: they pay from a link, and you&apos;re paid the moment they do.</p>}
        {all.length > 0 && (
          <ol className="block-list" style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
            {all.map((i) => (
              <li key={i.id}><Link href={`/home/invoices/${i.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="invoice-row" data-state={i.state}>
                <span className="grow"><strong>{i.client}</strong><span className="sub">{i.title} · {i.state === "paid" && i.paidAt ? <>paid <LocalTime iso={i.paidAt} style="date" /></> : <>{i.state === "overdue" ? "was due" : "due"} <LocalTime iso={i.dueAt} style="date" /></>}</span></span>
                <span style={{ display: "grid", justifyItems: "end", gap: 2 }}><strong>{formatAmount(BigInt(i.total), i.assetId)}</strong><span className="stamp">{STAMP[i.state]}</span></span>
              </Link></li>
            ))}
          </ol>
        )}
        <Link href="/home/invoices/new" className="btn">New invoice</Link>
      </main>
      <CreatorNav current="money" handle={user.handle} />
    </div>
  );
}

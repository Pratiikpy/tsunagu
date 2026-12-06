import { formatAmount, formatCkb } from "@tsunagu/core";
import type { InvoiceView } from "@/lib/invoices";
import { LocalTime } from "./LocalTime";
import { LocalPrice } from "./LocalPrice";

const BADGE = { open: ["Waiting", "未払"], paying: ["On its way", "送金中"], paid: ["Paid", "支払済"], overdue: ["Overdue", "期限切"], void: ["Cancelled", "取消"] } as const;

/** The bill itself (F_InvoicePay), the same for the creator and the client. */
export function Bill({ view }: { view: InvoiceView }) {
  const [label, ja] = BADGE[view.state];
  const fmt = (v: bigint) => formatAmount(v, view.assetId);
  return (
    <div className="card bill" style={{ gap: 10 }} data-testid="bill" data-state={view.state}>
      <div className="kv"><span className="sub">Bill 請求書 · {view.number}</span><span className={`pill ${view.state === "paid" ? "ok" : view.state === "void" || view.state === "overdue" ? "no" : "wait"}`}>{label} {ja}</span></div>
      <strong className="display" style={{ fontSize: 28 }} data-testid="bill-total">{fmt(BigInt(view.total))}</strong>
      <LocalPrice shannons={view.total} asset={view.assetId} />
      <span className="sub">Billed to {view.client} · sent <LocalTime iso={view.createdAt} style="date" /> · due <LocalTime iso={view.dueAt} style="date" /></span>
      <strong>{view.title}</strong>
      <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>
        {view.lines.map((l, i) => (
          <li key={i} className="kv"><span>{l.description}{l.quantity > 1 ? ` · ${l.quantity} × ${formatCkb(BigInt(l.unitPrice))}` : ""}</span><span>{fmt(BigInt(l.unitPrice) * BigInt(l.quantity))}</span></li>
        ))}
      </ul>
      {view.note && <span className="sub">&ldquo;{view.note}&rdquo; · {view.issuerName}</span>}
      {view.state === "paid" && view.paidAt && <span className="sub" data-testid="bill-paid">Paid <LocalTime iso={view.paidAt} />{view.receipt && <> · <a href={`/r/${view.receipt}`}>receipt anyone can check</a></>}</span>}
    </div>
  );
}

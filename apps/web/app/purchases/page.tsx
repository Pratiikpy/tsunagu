import { signInPath } from "@/lib/sign-in";
import { formatAmount } from "@tsunagu/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { purchasesOf, type Purchase, type PurchaseSection } from "@/lib/purchases";
import { currentUser } from "@/lib/server";
import { EmptyState } from "../_ui/EmptyState";
import { LocalTime } from "../_ui/LocalTime";
import { Scene } from "../_ui/Scene";

export const metadata: Metadata = { title: "My purchases", robots: { index: false } };

const SECTIONS: ReadonlyArray<{ id: PurchaseSection; title: string; jp: string; hint: string }> = [
  { id: "holds", title: "Money that waits", jp: "保留", hint: "Group orders, goals and requests holding your money. It is taken only if the deal happens; otherwise it comes straight back to your pocket." },
  { id: "shop", title: "Shop orders", jp: "注文", hint: "Where each parcel is. Confirm it here when it arrives." },
  { id: "unlocks", title: "Unlocks and chapters", jp: "解錠", hint: "Open them again any time from this device." },
  { id: "clubs", title: "Club months", jp: "会員", hint: "Each month you approved. Manage renewals in My clubs." },
  { id: "other", title: "Treats and bills", jp: "支払", hint: "Treats and bills you paid, each with its receipt." },
];

/** Everything this person paid for, in one place (ADR-194): reachable from the pocket and each receipt. */
export default async function PurchasesPage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const all = await purchasesOf(user.id);
  const row = (p: Purchase) => (
    <li key={p.id}>
      <div className="builder-row" data-testid="purchase" data-section={p.section} data-state={p.state}>
        <Link href={p.href} className="grow press" style={{ textDecoration: "none", color: "var(--ink)", display: "grid", gap: 2 }}>
          <strong>{p.title}</strong>
          <span className="sub">{p.payeeName} · {formatAmount(BigInt(p.paid), p.assetId)} · <LocalTime iso={p.at} style="date" /></span>
        </Link>
        <span style={{ display: "grid", gap: 4, justifyItems: "end" }}>
          {/* The record says "Refunded"; a fan reads the one word for money that went back (VOCABULARY.md). */}
          <span className="stamp">{p.state === "Refunded" ? "Returned" : p.state}</span>
          {p.receiptSlug && <Link href={`/r/${p.receiptSlug}`} className="sub" aria-label={`Receipt for ${p.title}`}>Receipt</Link>}
        </span>
      </div>
    </li>
  );
  return (
    <div className="phone wide">
      <Scene height={164} bg="var(--matcha-light)" patternArt="/art/boardfshoppaid-1.svg" back={{ href: "/pocket", label: "Back to Pocket" }} tate="購入" />
      <main className="pocket-body" style={{ gap: 16 }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <h1 className="display" style={{ margin: 0, fontSize: 24 }}>My purchases <span lang="ja" className="sub" style={{ fontSize: 14 }}>購入</span></h1>
          <Link href="/activity" className="btn second small" data-testid="purchases-activity">Activity</Link>
        </div>
        {all.length === 0 && <EmptyState cast="parcel" title="Nothing bought yet" testId="purchases-empty"
          line="Treats, orders you join, unlocks, shop items and clubs you pay for show here, with their receipts." />}
        {SECTIONS.map((s) => {
          const items = all.filter((p) => p.section === s.id);
          if (!items.length) return null;
          return (
            <section key={s.id} className="block-list" aria-label={s.title} data-testid={`purchases-${s.id}`}>
              <span className="sub"><strong>{s.title}</strong> <span lang="ja">{s.jp}</span> · {items.length}</span>
              <p className="hint" style={{ margin: "2px 0 6px" }}>{s.hint}</p>
              <ol>{items.map(row)}</ol>
            </section>
          );
        })}
      </main>
    </div>
  );
}

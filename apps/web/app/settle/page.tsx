import { signInPath } from "@/lib/sign-in";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { myLedgers } from "@/lib/ledgers";
import { currentUser } from "@/lib/server";
import { NewTab } from "./NewTab";

export const metadata: Metadata = { title: "Settle up" };

/** Shared tabs with friends. */
export default async function SettlePage() {
  const user = await currentUser();
  if (!user) redirect(await signInPath());
  const tabs = await myLedgers(user.id);
  return (
    <div className="phone">
      <main className="pocket-body" style={{ gap: 14 }}>
        <Link href="/pocket" className="see-all">← Pocket</Link>
        <h1 className="display" style={{ margin: 0, fontSize: 24 }}>Settle up <span lang="ja" className="sub" style={{ fontSize: 14 }}>精算</span></h1>
        <p className="sub" style={{ margin: 0 }}>Keep a tab with friends: a trip, a flat, a dinner. Tsunagu works out who owes whom, in as few payments as possible, and you pay from your pocket.</p>
        {tabs.length > 0 && (
          <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
            {tabs.map((t) => (
              <li key={t.id}><Link href={`/settle/${t.id}`} className="builder-row press" style={{ textDecoration: "none", color: "var(--ink)" }} data-testid="tab-row">
                <span className="grow"><strong>{t.title}</strong><span className="sub">{t.members} people</span></span>
              </Link></li>
            ))}
          </ol>
        )}
        <NewTab />
      </main>
    </div>
  );
}

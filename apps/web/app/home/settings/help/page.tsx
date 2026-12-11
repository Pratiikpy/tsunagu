import type { Metadata } from "next";
import { SettingsHeader } from "../SettingsHeader";

export const metadata: Metadata = { title: "Help" };

/** How held money works, and the fee (Settings → Help, Fees). */
export default function HelpPage() {
  return (
    <div className="phone">
      <SettingsHeader title="Help" jp="ヘルプ" back="/home/settings" />
      <main className="pocket-body" style={{ borderTop: 0, gap: 12 }}>
        <section className="card" aria-labelledby="held-title" style={{ gap: 8 }}>
          <h2 id="held-title" className="label" style={{ margin: 0 }}>How held money works</h2>
          <ul className="check-list">
            <li>When someone joins a group order, backs a goal or asks you a paid question, their money is held in their own pocket, not sent.</li>
            <li>It moves to you only when the condition is met: the order fills, the goal is reached, or you deliver the answer.</li>
            <li>If it isn&apos;t met by the deadline, it is released back to them, and their pocket takes it in the next time they open Tsunagu. Nobody has to ask for a refund.</li>
            <li>Anyone can check that an order really filled: the order page shows the proof, checked in their own browser.</li>
          </ul>
        </section>
        <section className="card" id="fees" aria-labelledby="fees-title" style={{ gap: 8 }}>
          <h2 id="fees-title" className="label" style={{ margin: 0 }}>Fees</h2>
          <p className="lead" style={{ margin: 0 }}><strong>Tsunagu fee: 1%</strong> of each payment that reaches you, taken as it crosses Tsunagu: treats, unlocks, shop items, memberships, answers and filled orders. Split shares and settle-up payments carry it too. Held money that goes back costs nothing.</p>
          <p className="sub" style={{ margin: 0 }}><strong>Network fee:</strong> the CKB network adds a tiny fee of its own (well under 0.01 CKB) when your pocket opens, takes money out or closes on chain. Payments between pockets have none.</p>
        </section>
      </main>
    </div>
  );
}

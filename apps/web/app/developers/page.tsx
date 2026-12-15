import type { Metadata } from "next";
import Link from "next/link";
import { pocketSettings } from "@/lib/server";
import { DevelopersArt } from "../_landing/art/heroes";
import { SitePage, SiteSection, SiteSteps } from "../_landing/SiteChrome";

export const metadata: Metadata = {
  title: "For developers: pay per request over HTTP 402",
  description: "How an app or AI agent pays a Tsunagu creator per request: call, get a Fiber invoice in a 402, pay it from your own node, then call again with the payment's preimage.",
};

/** The apps API exactly as `app/api/x/[handle]/route.ts` serves it (C_EditApi, ADR-74, ADR-76). */
export default function Developers() {
  const pct = pocketSettings.platformFeeBasisPoints / 100;
  return (
    <SitePage current="/developers" kicker="For developers" tate="つなぐ" art={<DevelopersArt />}
      title="Pay a creator per request, over HTTP 402"
      lede="A creator can open their shop, unlocks and other public listings to apps and AI agents, for a price per request. Your app pays each call from its own Fiber node. No account, no API key, no subscription.">

      <SiteSection id="flow" title="One payment buys one answer">
        <SiteSteps steps={[
          { title: "Ask without paying", body: <p>Send <code>GET /api/x/&lt;handle&gt;</code>. The answer is <code>402 Payment Required</code>, with a Fiber invoice for one request, the price, the most it can cost you, and what the paid answer will contain.</p> },
          { title: "Pay the invoice from your Fiber node", body: <p>Call <code>send_payment</code> with the invoice, setting <code>max_fee_amount</code> to the quote&apos;s <code>maxFeeAmount</code> and <code>max_fee_rate</code> to its <code>maxFeeRate</code>. Tsunagu&apos;s {pct}% is the routing fee your node offers, which Tsunagu&apos;s hub collects, so the total is never more than the price.</p> },
          { title: "Ask again with the proof", body: <p>Repeat the request with <code>Authorization: Payment &lt;payment preimage&gt;</code>. The preimage is revealed only when the payment completes, so presenting it proves the invoice was paid. It isn&apos;t a secret only you hold: the creator&apos;s pocket, Tsunagu&apos;s hub and any node on the route learn it as the payment completes, as with any Lightning-style 402. Each preimage buys exactly one answer; a second use gets <code>409</code>.</p> },
        ]} />
      </SiteSection>

      <SiteSection id="example" title="An example">
        <pre className="site-code" tabIndex={0} aria-label="Example requests and responses"><code>{`# 1. Ask for a quote
curl -i https://mytsunagu.online/api/x/<handle>

HTTP/1.1 402 Payment Required
WWW-Authenticate: Payment realm="tsunagu", invoice="fibt…", hash="0x…"

{
  "error": "Payment required",
  "price": "0.1", "asset": "CKB",
  "invoice": "fibt…", "paymentHash": "0x…", "expiresAt": "…",
  "maxFeeAmount": "0x…", "maxFeeRate": "0x…",
  "returns": { "description": "…", "counts": { … } },
  "how": "Pay the invoice from your Fiber node with send_payment, …"
}

# 2. Pay it from your own node (Fiber RPC)
send_payment {"invoice": "fibt…", "max_fee_amount": "0x…", "max_fee_rate": "0x…"}

# 3. Ask again with the preimage
curl https://mytsunagu.online/api/x/<handle> \\
  -H "Authorization: Payment 0x<preimage>"`}</code></pre>
        <p className="site-note">The quote&apos;s own <code>how</code> field is the exact instruction for that quote, written by the server that will check it. Amounts are examples. The server code is in the <a href="https://github.com/Pratiikpy/tsunagu">Tsunagu repository</a>.</p>
      </SiteSection>

      <SiteSection id="answers" title="What the server can answer">
        <table className="site-table">
          <caption className="sr-only">Responses from the apps API</caption>
          <tbody>
            <tr><th scope="row"><code>200</code></th><td>The paid answer. The payment is used up; the next call needs a new one.</td></tr>
            <tr><th scope="row"><code>402</code></th><td>A quote: pay its invoice, then call again with the preimage.</td></tr>
            <tr><th scope="row"><code>401</code></th><td>The proof is not for this creator&apos;s access, or that payment didn&apos;t go through. Pay a new quote.</td></tr>
            <tr><th scope="row"><code>404</code></th><td>This creator has no access for apps switched on.</td></tr>
            <tr><th scope="row"><code>409</code></th><td>Nothing to sell right now, for example an empty shop: no invoice is made, and a paid proof stays valid for later. Also returned when a proof is reused, or when the price is more than the creator can receive right now.</td></tr>
            <tr><th scope="row"><code>429</code></th><td>Too many unpaid quotes are open, or too many calls in a minute. Wait, then try again.</td></tr>
            <tr><th scope="row"><code>502</code></th><td>The network couldn&apos;t make an invoice. Nothing was charged; try again.</td></tr>
            <tr><th scope="row"><code>503</code></th><td>The creator is offline with no helper running, prices can&apos;t be read right now, or no payment slot is free. See <code>Retry-After</code>.</td></tr>
          </tbody>
        </table>
      </SiteSection>

      <SiteSection id="notes" title="Good to know">
        <ul className="ld-facts">
          <li><span className="ld-fact-icon" aria-hidden="true">✓</span><div><strong>Your node pays directly</strong><span>Tsunagu never holds your app&apos;s money. It goes from your node to the creator&apos;s pocket through Tsunagu&apos;s hub.</span></div></li>
          <li><span className="ld-fact-icon" aria-hidden="true">✓</span><div><strong>Receipts show caps</strong><span>Your node picks the routing fee, so app receipts show the price and the fee as &quot;at most&quot;.</span></div></li>
          {pocketSettings.rusd && <li><span className="ld-fact-icon" aria-hidden="true">✓</span><div><strong>CKB or RUSD</strong><span>The creator chooses the asset, and the quote names it.</span></div></li>}
          <li><span className="ld-fact-icon" aria-hidden="true">✓</span><div><strong>Splits apply</strong><span>If the creator shares this block with a collaborator, their share is sent automatically.</span></div></li>
        </ul>
        <p className="site-note">New to Fiber? Start with Fiber&apos;s own guides to <a href="https://www.fiber.world/docs/quick-start/run-a-node">running a node</a> and <a href="https://www.fiber.world/docs/quick-start/basic-transfer">a first payment</a>. Questions about Tsunagu itself are answered on <Link href="/help">Help</Link>.</p>
      </SiteSection>
    </SitePage>
  );
}

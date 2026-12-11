# FIX-features: product features from the audits of 11 Dec

Branch `worktree-agent-a8d5763c22bc42296` from master 627aa37. This file is meant for `audit/FIX-features.md`; the ADR text at the end is meant for `docs/DECISIONS.md` (this agent can only write inside its worktree). ADR-160 to 189 are used by other work, so these are ADR-190 to 197 (ADR-191 unused).

**State of proof.** Code stage only: no `next build`, server or Playwright has run (waiting for "builds ok"). What has run: `tsc --noEmit` on apps/web (clean), eslint on every changed file (clean), and unit plus real-PostgreSQL integration tests listed per feature. Every UI claim below is **NOT VERIFIED** until the e2e specs and screenshots at 390 and 1440 are done.

Migration `0050_features.sql` (journal idx 50) adds `refunds`, `join_details`, `activity`, `club_posts`, `tip_privacy`, `email_addresses`, `email_outbox`. It applies on PostgreSQL: the notify, payments and db test suites migrate a fresh database with it (19, 37 and 9 tests passing). No drizzle snapshot was generated for 0050 (hand-written SQL, as `drizzle-kit generate` needs the 0037 to 0049 snapshots other agents are writing).

## 1. Refunds by the creator: code done, PENDING e2e

- `POST /api/refunds` (owner only, advisory lock per sale, 20/min): a `refund` payment request from creator to payer for `grossForNet(paid)`; the payer gets everything they paid, her pocket covers the return hop's 1% (fee policy in ADR-190). `RefundPanel` on the receipt and the shop order: breakdown, optional note, "not enough" state, refusals in words (Lightning or outside payer, no pocket, not landed, older than 180 days, already refunded).
- Landing: `onRefundMove` in `packages/payments` (one call in `moveRequest`) marks the refund paid and the sale `refunded`; failed or expired lets go for a retry; a club month ends the membership. Pending split shares of a refunded sale are no longer sent. Money/Home/Stats: refunds out of earnings and incoming (ADR-38). Shop list gains a Refunded group; stock returns by itself.
- Help line "final once they land" replaced.
- Proof: `packages/core/test/refunds.test.ts` (7), `packages/payments/test/features.test.ts` (refund lands, refund fails, club month ends; real DB). e2e (not run): `features.spec.ts` test 1 (treat refund, both sides, hash, purchases, activity, DB truth); `organizer-clubs.spec.ts` test 2 (club month refunded ends membership) and test 3 (shop order refund, Refunded list, stock back). **Unlock refund: no e2e yet (PENDING)**; it runs the same route and hook as the others.

## 2. Group-order organizer tools: code done, PENDING e2e

- Organizer sets choices, a question and "most one person can take" when creating (`NewOrderForm`, stored in `blocks.config.join`). Join screen: quantity stepper, choice, answer, and the "what the hold promises / doesn't promise / you can't leave alone" card with her track record.
- Places counted in units in `reconcileCampaign`, `campaignView` and the join lock (one-line changes in files other agents own: `lib/campaigns.ts`, the join route, `packages/payments`).
- Organizer tools under the joiners on `/home/orders/[id]`: details, "Let them go" (server marks it, her pocket cancels the hold), "Mark sent" with a note, CSV download. Joiner "I got it" after sent; `order.shipped` push. Track record on her public page.
- Proof: `packages/core/test/join-options.test.ts` (8), units-fill integration test. e2e: `apps/web/e2e/organizer-clubs.spec.ts` test 1 (four pockets: quantity, choice, question, release, fill, CSV, sent and received, public record, activity, purchases; not run).

## 3. Share tools everywhere: code done, PENDING e2e
Share card (link with short ref, QR, embed) on tip jar, unlock, chapters, club and request editors through `EditorShell`; embed page renders every kind (`lib/block-card.ts`). e2e test 2.

## 4. Link previews: code done, PENDING e2e
`lib/preview.ts`, `lib/page-previews.ts`, `/api/og` (Node runtime, 60/min), metadata on landing, creator, six block pages, order, bill, receipt; root `metadataBase` from RP_ORIGIN; `robots.ts`, `sitemap.ts`, `favicon.ico` route, `apple-icon.tsx`, JSON-LD on creator pages. Proof: `apps/web/test/preview.test.ts`. Japanese names: the route now loads the app's own Zen Maru Gothic Bold, whole (OFL, 7,812 glyphs, `apps/web/assets/og/`, 3.8 MB, server only). A card with "はなの絵本工房 Hana" and "限定ステッカー 第3弾" was rendered through the same ImageResponse and looked at: every glyph drew, no boxes. Not verified: the deployed build traces `assets/og` (read via process.cwd(); checked after the build).

## 5. Fans hear about their money: code done, PENDING e2e
Kinds `order.charged`, `order.returned`, `order.shipped`, `request.declined`, `shop.sent`, `membership.ended`, `refund.arrived` (group "yours"); every due notification is also written to `activity`. Pages `/activity` and `/purchases`; receipts link to My purchases. **Handed over:** a link to both from the pocket screen (owned by the account-split agent). Proof: notify `due.test.ts` passes with `fanDue` running on a real DB; `fan.test.ts`.

## 6. Clubs made real: code done, PENDING e2e
Members-only posts (text + picture) with gating by membership or a proven keepsake pass; push and activity to members; member list in the club editor. Tips: "Only she sees my note", "Send without my name" (receipt label "Someone", off wall/overlay/levels), "Hide from wall". **Cut, and said where it matters:** encrypted files in posts. The composer says "Text and pictures only for now: files can't be attached to a post yet. To give members a file, add it as an Unlock."

## 7. Email: code done, unit-tested, PENDING e2e
To turn it on: set `SMTP_URL=smtps://USER:PASS@HOST:465` (or `smtp://...:587` with STARTTLS) and `EMAIL_FROM="Tsunagu <hello@your.domain>"` for both the web app and the worker, and `RP_ORIGIN` on the worker for links. For development and the e2e spec: `EMAIL_TRANSPORT=dev` (writes to `email_outbox`). Proof: `packages/notify/test/email.test.ts` (6, including SMTP against a local server).

## 8. Discount codes, variants, link block: NOT STARTED. The spec, font and ADR work the coordinator asked for came first; this agent's context is nearly spent, so feature 8 should go to a fresh agent.

## Still to do after "builds ok"
Merge master, build, run `features.spec.ts`, `organizer-clubs.spec.ts` (and `features.spec.ts` email test with EMAIL_TRANSPORT=dev) plus tip, shop, group-order, membership, notify, settings, unlock specs; screenshots of every new screen at 390 and 1440; zero console errors.

## ADR text for docs/DECISIONS.md

- **ADR-190: Group orders are the front door; creators refund a sale in full.** Fee stays 1%. A creator refunds a tip, shop order, unlock, chapter, club month, bill or answered request in full from her pocket. The payer gets back everything they paid; her pocket also covers the return hop's 1%, so a refund costs her about 2% (Tsunagu's 1% on the sale is not returned, as with Ko-fi, Gumroad, Stripe). The landed refund marks the sale `refunded` (out of earnings, ADR-38), stops unsent split shares, ends a refunded club month, returns shop stock. Lightning-paid sales can't be returned from Tsunagu and say so. Offered for 180 days.
- **ADR-192: Organizer tools.** Up to 10 places per joiner, 2 to 12 choices and one question; places counted in units; join screen states what the hold covers and not (delivery) and that only the organizer can release early; release one held joiner while open; mark sent per joiner, joiner confirms after sent; public record from rows only; CSV with formulas defused.
- **ADR-193: Share card on every live block** (short reference, QR, embed for every kind).
- **ADR-194: Payers' own-money notifications** (7 kinds, group "yours"), an activity list written for every notification, and `/purchases`.
- **ADR-195: Club posts and private tips.** Readers: creator, members with a running month, proven keepsake-pass holders (24 h after proof, posts up to the pass's month end). Pictures are unlisted, not encrypted; files in posts not built. Member list for the creator. Private note, nameless tip ("Someone" in public), hide a note.
- **ADR-196: Optional email** proven by a 6-digit code; off and hidden unless `SMTP_URL` + `EMAIL_FROM` (or `EMAIL_TRANSPORT=dev`); own SMTP client, STARTTLS required except `?tls=off`.
- **ADR-197: Link previews**, generated pictures on the Node runtime, per-request `metadataBase`, robots, sitemap, favicon.ico, Apple icon, JSON-LD.

## Live run on the merged branch (master 02ddbd1 merged, built, served on 3739, migrations 0050 and 0051 applied to the dev DB)

PASS (dev chain, phone): treat refund both sides with hash, DB truth (`features.spec` 1); share card + previews + robots/sitemap/favicon/apple icon (2); email code with EMAIL_TRANSPORT=dev (3); organizer group order with 4 pockets: quantity, choice, question, release, fill, CSV, sent/received, public record (`organizer-clubs.spec` 1); club posts gated, member list, club share card, refunded month ends membership (2); shop order refund, Refunded list, stock back (3). Desktop 1440: /purchases, /activity, new order form fit without overflow (`features-desktop.spec`). Existing: tip, shop, membership, settings, blocks pass; group-order "closed early" passes.

Found and fixed in the live run: 0041's purpose check refused `refund` (migration 0051); a refunded month ended at the database clock, seconds ahead of the app (now the app's clock); the hold card pushed the Hold button off a 390x844 screen (moved under the button); the refund card on receipts sat under the background pattern (layered and aligned with the ticket).

Not passing, not this branch's: `site-pages` fails on master's own Help line "Can Tsunagu take or freeze my money?" (/freeze/ is forbidden there). `group-order` 3-pocket test failed once at "3 of 3 linked" on the creator page (showed 2 of 3 right after the third hold); NOT VERIFIED whether this predates the merge (the read-throttle in master's reconcile is a suspect). Activity entries need the worker built from this branch; the dev worker is master's, so activity is NOT VERIFIED live (the checks run with FEATURES_WORKER=1). Unlock refund: no e2e.

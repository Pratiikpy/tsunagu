# QA and audit rounds

Each round was read-only first (findings with evidence), then fixed, then re-tested. The finding
lists and fix logs live in the project workspace (`qa/`, `audit/`); this is their summary. Decisions
they produced are in [../DECISIONS.md](../DECISIONS.md).

| When | Round | Scope | Found | Outcome |
|---|---|---|---|---|
| 5 and 6 Dec | Independent product audit | The whole product against its requirements | Gaps in supporter levels, the stream overlay, CSV export, commissions and bookings, the public fill proof, funding calls cut off at 20 s, a hub out of coins, payments above the receive limit, a keyboard bug, slow receiving (9 to 10 s) | Fixed and re-tested; receiving went to 3 to 6 s |
| 7 Dec | Second independent audit | Money paths | 11 findings, among them RUSD split shares never paid, receiving room promised too briefly (ADR-25), a recovery counting unrelated deposits, double purchases under concurrency | Fixed (ADR-25, ADR-26) |
| 7 Dec | Code audit | Code against the design | 7 findings: a recovery could finish before the channel reserve or a returning hold was claimed; one failed join left an order "partial" for ever; full orders took more joins; paid app requests skipped receipts and split shares; settle-up could be paid twice; quiet hours ran on UTC | Fixed with tests (ADR-34 to ADR-37) |
| 8 Dec | Full QA run, eight areas | 2,235 listed checks: sign-up and pocket; tips, shop, unlocks, chapters, clubs, invoices; group orders, goals, questions; builder and public page; splits, settle-up, apps API; money screens, push, CSV; API and security; phone visual, accessibility, speed | 112 FAIL across the areas, one blocker (an organizer's pocket refused holds after one refund, so orders couldn't be confirmed) | All fixed (ADR-46 to ADR-85) |
| 9 Dec | Dependency failures | The hub, block production, PostgreSQL and the worker, each stopped in turn, against a treat, a group-order join and a take-out | 4 of 12 failed, all on wording or a stuck screen; no money was charged or recorded wrongly in any case | Fixed; the hub-stopped case rerun and passed |
| 10 Dec | QA of the new features | Guided start, stats and operator page, site (79 checks); Lightning and keepsakes (90 checks) | 10 and 12 findings; the serious ones: a paid Lightning unlock lost on reload, a Lightning shop buyer who couldn't be reached | All fixed; a new spec covers Lightning unlocks, shop items and bills |
| 10 Dec | Visual and UX audit | Every screen at 390 and 1440 px | 48 findings (5 P1, 24 P2, 19 P3) | All closed (ADR-112 to ADR-120) |
| 11 Dec | Eleven audits | Judge's eye against the hackathon brief (scored 57 of 90), feature completeness, fan journey, creator journey, backend, security, documents, landing and copy, depth of Fiber use, business, performance and operations | Security: no critical or high, 5 medium, 13 low. Fiber: 7 P1 (among them money stranded after a hub force close, the hub's powers left unstated, sign-in tokens expiring after 30 days). Backend: 5 P1 money-path issues. Fan: 7 P1; creator: 9 P1; site: 7 P1; operations: 6 P1 | Fixed on ten branches and merged (`2f8705e`): ADR-121 to ADR-126, ADR-140 to ADR-147, ADR-150 to ADR-161, ADR-170 to ADR-177, ADR-180 to ADR-185, ADR-190 to ADR-197, ADR-200 to ADR-217, ADR-220 to ADR-228. A second security pass found two holes in the first fixes, both closed: uploads over 10 MB were cut short by the proxy, and repeated failed backup saves could freeze a pocket |

## What the 11 Dec fixes changed, in short

- **Money paths.** A charge is recorded before the hub is called; goal holds are capped; a late
  payment on a replaced request lands on the right sale; confirming races the deadline safely; held
  money is not counted as free receiving room.
- **Fiber.** A pocket brings home the money of a channel the hub force-closed; pockets renew their
  own hub sign-in; chain reads are cross-checked with a public node; per-network script profiles;
  the hub's contribution sized by role; payments crossed Fiber's public node.
- **Operations.** Checkpoint pruning, hourly backups, a hub restore drill that passed, health and
  readiness endpoints, alerts, a runbook and a go-live checklist.
- **Product.** The site leads with group orders; fans get accounts without a page; creators can
  refund in full; organizer tools; share cards; payers' own notifications; club posts; optional
  email; shop choices and discount codes; link blocks; own-money prices on orders.
- **Security.** Fresh passkey checks for attaching a pocket, saving its kit and starting a recovery;
  sliding sessions in a `__Host-` cookie; token revocation at recovery; streamed uploads with
  quotas; bounded chain reads.

What remains unproven after these rounds is listed in [../NOT-VERIFIED.md](../NOT-VERIFIED.md).

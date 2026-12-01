# SDD ledger — plan: docs/superpowers/plans/2026-12-01-recurring-backend.md

Baseline: existing isolated worktree; new branch codex/robokassa-server-subscriptions-20261201 from d9221f3, origin/main e4d2ccf merged. Existing generated-file stat dirt has no logical diff, preserved. Main includes153, new136 timestamp follows it. Offline baseline green (full output output/recurring-backend-baseline.log).

Ruling: use manual ledger because Windows Bash SDD helper previously failed; record task boundaries here — cost: manual bookkeeping, no testing shortcut.

Ruling: user asked to proceed without more design questions; settled scope from supplied TЗ, implement inline and leave production disabled — cost: technical decisions require review, not additional user interruptions.

Pre-flight: Task1 snapshot/receipt fields consumed by Task2 signer and Task3 worker; same exact persisted receipt, parent invoice and separate internal phase required. Public status purchase_kind remains new_period/upgrade, not renewal. Task3 consumes cancellation lock owned by Task1; session-level worker lock and xact cancellation lock must use same user key.

Ruling: price changes without delivered10-day notice block automatic charging, rather than charge stale or higher price — cost: potential missed renewal until notice/reconsent, preferred to unauthorised debit.

Ruling: no grant from OpStateExt net OutSum; only signed ResultURL grants — cost: missing callback needs provider replay/operator action, avoids charging/granting wrong amount.

Task1: complete. Six real SQL tests RED on missing create_billing_checkout → GREEN6/6 using PGlite+vector and migrations through135/150. Bundle-failure injection verified rollback of the tariff and a durable two-channel alert. Full offline suite green (output/recurring-task1-suite.log). The first full run correctly failed the existing deletion-table inventory: added the two financial journals to the explicit retained list; no deletion implementation changed. Auth deletion nulls owner IDs, room deletion/suspension disable renewals. Historical orders/receipts unchanged.

Ruling: add pinned dev-only PGlite/vector/postgres packages for repeatable SQL acceptance instead of relying on an absent ignored tmp runtime — cost: larger development installation. npm reports21 dependency advisories; attribution/exploitability not audited in this task, no blanket audit fix or unrelated upgrade applied.

Task2: complete. Signed live POST builder and authenticated create/manage endpoints; protocol3/3 and HTTP3/3 RED→GREEN. Full offline1940+60+547+974=3521 green. Exact saved receipt bytes signed, first recurring plan vs one-time packs separated; manage/cancel stays available with sales disabled; foreign origin/guest/unknown fields/duplicate JSON/oversize fail before storage, generic errors redact internal details. Endpoints only prepared, not deployed. Creation still date-gated by DB terms.

Ruling: send a normal reminder48hours before renewal and process at most3charges/2reconciliations/4notifications per5-minute cycle — bounded pilot throughput; cost: queue capacity must be monitored/increased for mass launch.

Task3: SQL renewal/price-notice/outbox paths RED→GREEN; added service-only support cancellation. PGlite SQL12/12. Real local PostgreSQL17 concurrency2/2: worker role denied message reads/grants/direct order updates, second worker busy, user cancellation observed waiting on actual advisory lock, callback settles while lock held. First native harness run exposed PostgreSQL17 role SET provisioning; test membership fixed, deployment instruction records it. Deno check4entrypoints passed with --node-modules-dir=none. Without that flag local Deno initially lacked existing nodemailer package; production source not changed to hide it. First build failed the existing proxy guard because no public build env was set; rerun must supply dummy public env, never a secret.

Ruling: uncertain attempts leave a durable delayed owner alert at reservation, before HTTP — a process crash cannot erase the warning; cost: mail delivery is at-least-once and can duplicate after a crash between SMTP acceptance and ack, never a monetary retry.

Task3: complete. Final pre-review offline1945+60+551+977=3533 green; SQL12/12 is included. Additional real HTTP→SQL→signed-form acceptance passed1/1 without grants. Bounded provider stream timeout tested with an actually stalled body (8seconds), not merely a thrown mock error. Native concurrency2/2 repeated green, Deno4/4 green, typecheck green, lint0errors/18baselinewarnings. Build passed with public dummy configuration and bundle-proxy guard. No real payment, email, Telegram, account or production request used.

Final review: fresh read-only review_recurring_backend, gpt-6.2-astra high, range452475e..db2a6a1. Two Critical+seven Important accepted by actual effect, one fix pass. SQL reproduction6/6 RED→GREEN: active-vs-pending cancellation, payable upgrade vs renewal, last billed price baseline, stale outbox, late superseded initial, latest effective terms. Protocol/worker reproductions4/4 RED→GREEN: complete callback configuration before SQL, last-moment entitlement revalidation, observable preparation failure, authoritative absence distinct from transport error. Extended late-closed-initial regression RED(applied)→GREEN(paid_unfulfilled). No second reviewer.

Final: fixed cancellation: active chain selected first, pending agreements exposed separately, account-wide revocation with ownership check, current paid period retained. Fixed both transition directions: all pending initial plan orders block automated renewal; only actual API Result.Code3 after expiry+15minutes closes an absent initial checkout. Renewal uncertainty never retried. Last-moment SQL authorize operation checks full entitlement, DB gates and session PID; known no-send is terminal not_sent, ambiguous post-decision failures remain conservative.

Final: fixed late replaced/failed initial: paid_unfulfilled without replacing current chain. Initial consent immutable, last_billed amount/revision updated only on real fulfillment; every price transition compared consistently. Outbox checks current period/revision and final dispatch state. Superseded terms rejected for new keys, old accepted-key replay unchanged. Incomplete result/signing settings stop create before SQL but not cancel. Preparation failures surface503 while committed notifications still drain.

Final: minor (deferred): owner renewal-failure text still uses customer-oriented copy without order reference; operational outbox/SQL retain the reference. No money or delivery-state change; improve wording separately.

Final: minor (deferred): handoff lacks exact production deployment commands/canonical runbook reference. Deployment is expressly outside this task; Claude must use the current selfhost release process, not invent commands from this report.

Final: Ruling: actual provider acceptance, live fiscal/settlement/tax behavior and callback replay remain unproven — no real transaction authorized; launch gated on separate explicit acceptance — cost: local green tests are NOT proof of a functioning merchant.

Final: Ruling: real mail/Telegram/inbox delivery and deployment credentials/RLS/DSN/proxy/scheduler must be validated on the target before enablement — this fixture has its own auth.users; SMTP acceptance is not inbox delivery — cost: rollout still needs integration checks.

Final: Ruling: no distributed-transaction guarantee across physical DB loss and external HTTP; reservation commits first, final SQL authorization commits the send decision, then HTTP, with no automatic monetary retry — cost: uncertain payments can need manual resolution/refund rather than automatic repair.

Final: Ruling: pilot throughput, UI hookup/previous legal work, actual historic-balance migration and refund/recovery decisions remain separately gated — scope is backend preparation, not mass launch or legal approval — cost: further approved work is needed before selling.

Verification note: first Edge launch failed sandbox ACL; elevated local-only rerun launched and first cold Vite navigation exceeded the existing1.5second harness limit (19/20). Unchanged warmed runner20/20, zero external traffic. Full-suite pass during fix development caught the newly added closed-initial case before its fix; fresh targeted case green. A later full run hit unrelated existing appLock.cases.test.ts:26 (random salt/hash substring contains the four code digits); standalone unchanged rerun passed. PIN/hash code not changed. Record this intermittent false-positive rather than hiding or broadening this task to change authentication tests.

Final verification: fresh full offline1947+60+553+983=3543/3543, fail0/skipped0 (output/recurring-release-suite-rerun.log), including SQL18/18 and real worker/HTTP tests. Native concurrency2/2 repeated after review fixes; Deno4entrypoints/typecheck/build pass, lint0errors/18baselinewarnings, browser20/20. Pre-review head db2a6a1 was not accepted as ready; final fixes are verified by regression tests, no second review claim. No push/merge/deployment or production writes.

Task4: complete as local backend preparation and handoff, not live integration. Report docs/robokassa-recurring-backend/report.md carries all rulings, deferred minors, untested production conditions, dependency-audit caveat and remaining release gates. Keep branch as-is under the existing no-publication boundary; do not ask for a redundant integration menu.

Cleanup: verified exact container ID before stopping/removing only staysee-recurring-local-20261201, the disposable fixture created by this task; no production data/other containers touched. PGlite generated data disappears on close; source fixtures and reports retained. Final frozen Deno check4/4 exit0 from the approved environment; an extra sandbox cached-only attempt had a different/missing npm cache and DNS denial, not a compilation defect. No package/source changes made to work around that environmental failure.

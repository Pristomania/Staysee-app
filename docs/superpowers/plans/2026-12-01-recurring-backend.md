# Recurring backend implementation plan

Spec: `docs/superpowers/specs/2026-12-01-recurring-backend.md`. Inline implementation, no per-task subagents. Existing worktree is isolated. Global constraints: no production writes, no secrets, no payment enablement, no chat/model/memory edits, preserve old invoices. Reserve migration136 (timestamp after153). Keep existing public pricing file untouched.

## Task 1 — persisted checkout and subscription lifecycle

Files: `supabase/migrations/20261201130000_136_recurring_billing.sql`, `scripts/lib/recurring-billing-test-db.mjs`, `scripts/recurring-billing-sql.test.mjs`.

Interfaces: `create_billing_checkout(user,product,key,merchant,add_voice,offer_hash,recurring_text,fiscal_text) -> stored order`; `get_my_subscription()`, `cancel_my_subscription(subscription_id)`; wrapper `confirm_billing_live_order(order,amount)` preserves old path.

- [x] Write actual SQL tests before migration. Assert disabled by default, future-terms gate, strict consent, immutable receipt/idempotency, bundle atomicity, paid period/pack preservation, cancellation/repeated callback/self-only permissions and deletion/suspension.
- [x] Run `node --test scripts/recurring-billing-sql.test.mjs`; expected RED on missing new RPC, not fixture setup failure.
- [x] Implement schema/RPCs, validate by applying real migrations through135/150 in isolated fixture. Expected all new tests green.
- [x] Full offline suite, commit task1.

## Task 2 — signed protocol and authenticated endpoints

Files: `_shared/robokassaLiveCheckout.ts`, `_shared/robokassaBillingHttp.ts`, corresponding cases tests and runtime entrypoints `robokassa-live-create`, `robokassa-subscription`.

Interfaces: stored receipt is exact signing input; `buildLiveCheckout(snapshot,config,email,previousInvoice?) -> POST form`; `createBillingHttp(deps) -> Request handler` resolves JWT owner server-side. No credential goes to form/client except signature.

- [x] Test literal independent SHA256 vectors, one/two receipt lines, Recurring only on initial plan, PreviousInvoiceID only first invoice, malformed/expired/wrong-shop snapshots, unauthorized/CORS/body bounds/disabled checks.
- [x] Run new tests RED, implement, run GREEN and full offline suite, commit task2.

## Task 3 — recurring worker, notifications and concurrency

Files: same migration136 while unshipped, `_shared/robokassaBillingWorker.ts`, `_shared/robokassaBillingRuntime.ts`, `robokassa-billing-worker/index.ts`, `scripts/recurring-billing-concurrency.local.mjs`, shared worker tests.

Interfaces: `prepare_billing_renewal(subscription_id)` commits unique attempted order; worker owns a reserved session and advisory lock, sends once, records only accepted/unknown, ResultURL grants. Durable outbox has separate email/Telegram outcomes. Cancellation shares lock.

- [x] Tests RED: due before/at cutoff, repeat worker, failure/timeout no retry, first parent invoice, bundle excluded, callback before HTTP return, stale after upgrade, price notice gate, each alert channel independently retried.
- [x] Implement and run tests GREEN. Multi-session local PostgreSQL test holds actual advisory lock while cancel waits, then proves no later dispatch; parallel workers create one order.
- [x] Full suite, commit task3.

## Task 4 — handoff and review

- [x] Validate disabled flags, endpoint deployment/config names, operator reconciliation and rollback instructions in `docs/robokassa-recurring-backend/README.md` and report. Exact deployment commands/runbook reference remain a deferred Minor, not an instruction to deploy.
- [x] Run offline/lint/typecheck/build and existing subscription browser fixture. One fresh read-only reviewer (`gpt-6.2-astra`, high), fix Important/Critical once with RED→GREEN, green suite.
- [x] Commit, keep branch local; report precise readiness, not production completion.

## Review focus

1. Session/pool failure cannot release cancellation lock before the send decision; callback lock order cannot deadlock worker.
2. Auth deletion/manual grants/upgrade during an uncertain charge cannot resurrect consent or downgrade access.
3. Signed receipt must be the saved exact bytes, all Shp fields covered, no provider retry after uncertainty.
4. Default privileges, revoked helper RPCs and arbitrary body fields must not bypass owner checks/terms date gate.
5. Outbox crash/retry must not lose one channel or mark undelivered price notice as delivered.
